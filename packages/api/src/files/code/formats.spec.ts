import { getCustomFileType, mergeFileConfig } from 'librechat-data-provider';
import type { TFile, TurnDeliveryRouting, TFileExtensionRules } from 'librechat-data-provider';
import type { FileFormatAgent } from './formats';
import { addFileFormatInstructions } from './formats';

const HOW = 'Read it with scikit-rf: n = skrf.Network(path)';

const file = (filename: string, type: string, metadata?: TFile['metadata']) =>
  ({ file_id: filename, filename, type, metadata }) as TFile;
const custom = (filename: string) =>
  file(filename, getCustomFileType(filename.split('.').pop() ?? ''));

function instruct({
  queued = [],
  live = [],
  executeCode = true,
  extensions = {
    s2p: { parse: true, instructions: HOW },
    s4p: { parse: false, instructions: `${HOW} ` },
    dwg: { parse: false, instructions: 'Use ezdxf' },
    raw: { parse: false, instructions: ' ' },
  },
}: {
  queued?: TFile[];
  live?: TFile[];
  executeCode?: boolean;
  extensions?: TFileExtensionRules;
}): string | undefined {
  const agent: FileFormatAgent = {
    fileConsumers: { executeCode, fileSearch: false },
    deliveryRouting: { fileConfig: mergeFileConfig({ extensions }) } as TurnDeliveryRouting,
    provisionState: {
      codeEnvFiles: queued,
      vectorDBFiles: [],
      aliveFileIds: new Set(),
      agentScopedFileIds: new Set(),
    },
    tool_resources: { execute_code: { files: live } },
  };
  addFileFormatInstructions(agent);
  return agent.dynamicToolContextMap?.code_file_formats as string | undefined;
}

describe('addFileFormatInstructions', () => {
  it('covers files waiting for upload and files the sandbox already has', () => {
    const context = instruct({ queued: [custom('a.s2p')], live: [custom('plan.dwg')] });
    expect(context).toContain(`.s2p:\n${HOW}`);
    expect(context).toContain('.dwg:\nUse ezdxf');
  });

  it('says shared instructions once, for a format that is never read as text too', () => {
    const context = instruct({ queued: [custom('a.s2p'), custom('b.s2p'), custom('c.s4p')] });
    expect(context).toContain(`.s2p, .s4p:\n${HOW}`);
    expect(context?.split(HOW)).toHaveLength(2);
  });

  it('goes by the type routing saw when the stored type changed', () => {
    const converted = file('a.s2p', 'text/plain', { routingMimeType: getCustomFileType('s2p') });
    expect(instruct({ live: [converted] })).toContain(HOW);
  });

  it.each([
    ['code execution is off', { queued: [custom('a.s2p')], executeCode: false }],
    ['the rule is gone', { queued: [custom('a.s2p')], extensions: {} }],
    ['the instructions are blank', { queued: [custom('a.raw')] }],
    ['only built-in formats are attached', { live: [file('a.csv', 'text/csv')] }],
  ])('adds nothing when %s', (_reason, input) => {
    expect(instruct(input)).toBeUndefined();
  });
});
