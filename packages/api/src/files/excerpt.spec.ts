import { getCustomFileType } from 'librechat-data-provider';
import type { TFile, TurnFileConsumers } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { TarsTurnFiles } from '~/tars/files/turn';
import type { ServerRequest } from '~/types';
import {
  applyTurnDelivery,
  applyCheckpointDelivery,
  resolveTurnDeliveryRouting,
} from '~/agents/files/delivery';
import { countTurnTextChars, excerptPreviewedFiles } from './excerpt';
import { countTokens } from '~/utils/tokenizer';
import { extractFileContext } from './context';
import * as turn from '~/tars/files/turn';

const runsCode: TurnFileConsumers = { executeCode: true, fileSearch: false };
const noReader: TurnFileConsumers = { executeCode: false, fileSearch: false };

const row = (index: number): string => `${index}.000000 0.912345 -12.345678 0.101010 80.202020`;
const touchstone = (rows: number): string =>
  ['# GHZ S MA R 50', ...Array.from({ length: rows }, (_, index) => row(index))].join('\n');

const upload = (text: string | undefined, overrides: Partial<TFile> = {}): TFile =>
  ({
    file_id: 'file-1',
    filename: 'filter.s2p',
    type: getCustomFileType('s2p'),
    source: 'local',
    bytes: text?.length ?? 10,
    text,
    llmDeliveryPath: 'none',
    metadata: { destinationChosen: false },
    ...overrides,
  }) as TFile;

const config = { fileConfig: { extensionPreviewTokens: 200 } };
const req = { config } as unknown as ServerRequest;
const routing = resolveTurnDeliveryRouting({
  agent: { provider: 'openAI' },
  config: config as unknown as AppConfig,
});

const contextOf = (files: TFile[]) =>
  extractFileContext({ attachments: files, req, tokenCountFn: countTokens });

describe('an admin-defined format on a turn', () => {
  it('sends the opening alone while code execution has the complete file', async () => {
    const text = touchstone(2000);
    const [file] = applyTurnDelivery([upload(text)], { routing, consumers: runsCode });
    expect(file).toMatchObject({ llmDeliveryPath: 'text', previewTokens: 200, text });

    const context = await contextOf([file]);
    expect(context).toContain('[Excerpt: only the first');
    expect(context).toContain(`of ${text.length} characters`);
    expect(context).toContain('The complete file "filter.s2p" is available to code execution');
    expect(context).toContain('# GHZ S MA R 50');
    expect(context).not.toContain(row(1000));
    expect(await countTokens(context ?? '')).toBeLessThan(400);
  });

  it('never ends the excerpt inside a line', async () => {
    const [file] = await excerptPreviewedFiles(
      [{ filename: 'filter.s2p', text: touchstone(2000), previewTokens: 200 }],
      countTokens,
    );
    const lines = file.text.split('\n');
    expect(touchstone(2000).split('\n')).toContain(lines[lines.length - 1]);
  });

  it('sends the whole text of a file short enough, without a notice', async () => {
    const text = touchstone(2);
    const [file] = applyTurnDelivery([upload(text)], { routing, consumers: runsCode });
    const context = await contextOf([file]);
    expect(context).toContain(text);
    expect(context).not.toContain('[Excerpt');
  });

  it('sends the whole text when no code execution can read the rest', async () => {
    const text = touchstone(300);
    const [file] = applyTurnDelivery([upload(text)], { routing, consumers: noReader });
    expect(file.llmDeliveryPath).toBe('text');
    expect(file).not.toHaveProperty('previewTokens');
    expect(await contextOf([file])).toContain(row(299));
  });

  it('restores the whole text when a later pass finds code execution gone', async () => {
    const text = touchstone(300);
    const [first] = applyTurnDelivery([upload(text)], { routing, consumers: runsCode });
    const [second] = applyTurnDelivery([first], { routing, consumers: noReader });
    expect(await contextOf([second])).toContain(row(299));
  });

  it('leaves a file without readable text to tools', async () => {
    const files = [upload(undefined)];
    expect(applyTurnDelivery(files, { routing, consumers: runsCode })).toBe(files);
    expect(await contextOf(files)).toBeUndefined();
  });

  it('keeps a text destination the user chose whole', () => {
    const chosen = upload(touchstone(300), {
      llmDeliveryPath: 'text',
      metadata: { destinationChosen: true },
    } as Partial<TFile>);
    expect(applyTurnDelivery([chosen], { routing, consumers: runsCode })[0]).toBe(chosen);
  });

  it('never cuts any other format', () => {
    const csv = upload('a,b\n1,2', { type: 'text/plain', llmDeliveryPath: 'text' });
    expect(applyTurnDelivery([csv], { routing, consumers: runsCode })[0]).not.toHaveProperty(
      'previewTokens',
    );
  });
});

describe('an admin-defined format with paged reading on', () => {
  const pagedReq = {
    config: { fileConfig: { ...config.fileConfig, longFiles: { enabled: true, pagedRead: true } } },
  } as unknown as ServerRequest;

  beforeEach(() => {
    jest
      .spyOn(turn, 'getTarsTurnFiles')
      .mockReturnValue({ readableFileIds: new Set(['file-1']) } as unknown as TarsTurnFiles);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const cutContextOf = (files: TFile[], contextTokens: number) =>
    extractFileContext({
      attachments: files,
      req: pagedReq,
      tokenCountFn: countTokens,
      contextTokens,
    });

  /** An excerpt opens with its own notice, so a position in it is not one in the stored text. */
  it('names no offset to read on from when a small window cuts an excerpt', async () => {
    const [file] = applyTurnDelivery([upload(touchstone(2000))], { routing, consumers: runsCode });
    const context = await cutContextOf([file], 200);
    expect(context).toContain('[Excerpt: only the first');
    expect(context).toContain('[Truncated: "filter.s2p"');
    expect(context).not.toContain('read_attachment_text');
  });

  it('names an offset in the stored text when no code execution can read the rest', async () => {
    const text = touchstone(2000);
    const [file] = applyTurnDelivery([upload(text)], { routing, consumers: noReader });
    const context = (await cutContextOf([file], 2000)) ?? '';
    const [, offset] = /file_id="file-1" and offset=(\d+)/.exec(context) ?? [];
    expect(context).toContain(`${text.slice(0, Number(offset))}\n\n[Truncated:`);
  });
});

describe('what a previewed file counts toward the turn limits', () => {
  it('counts the excerpt, not the stored text', () => {
    const text = touchstone(5000);
    expect(countTurnTextChars({ text })).toBe(text.length);
    expect(countTurnTextChars({ text, previewTokens: 200 })).toBeLessThan(text.length / 10);
    expect(countTurnTextChars({ text: null })).toBe(0);
  });

  it('charges a resumed turn the same way', () => {
    const text = touchstone(5000);
    const [custom, csv] = applyCheckpointDelivery([
      upload(text),
      upload(text, { type: 'text/csv' }),
    ]);
    expect(countTurnTextChars(custom)).toBeLessThan(text.length);
    expect(countTurnTextChars(csv)).toBe(text.length);
  });
});
