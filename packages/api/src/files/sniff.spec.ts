import fs from 'fs';
import os from 'os';
import path from 'path';
import { getCustomFileType } from 'librechat-data-provider';
import { sniffText, readSniffedText, requireSniffedText } from './sniff';

const touchstone =
  '! Filter, port 1->2\r\n# GHZ S MA R 50\r\n1.0 0.9 -12.5 0.1 80.2 0.1 80.1 0.8 -9\r\n';

/** `量測` in Big5. */
const big5Han = Buffer.from([0xb6, 0x71, 0xb4, 0xfa]);

describe('sniffText', () => {
  it('reads UTF-8, with or without a byte order mark', () => {
    expect(sniffText(Buffer.from(touchstone))).toBe(touchstone);
    expect(sniffText(Buffer.from(`\uFEFF量測 ${touchstone}`))).toBe(`量測 ${touchstone}`);
  });

  it('reads UTF-16 by its byte order mark', () => {
    const little = Buffer.from(`\uFEFF${touchstone}`, 'utf16le');
    expect(sniffText(little)).toBe(touchstone);
    expect(sniffText(Buffer.from(little).swap16())).toBe(touchstone);
  });

  it('reads Big5 when Chinese characters run together', () => {
    const buffer = Buffer.concat([Buffer.from('! '), big5Han, Buffer.from(`\r\n${touchstone}`)]);
    expect(sniffText(buffer)).toBe(`! 量測\r\n${touchstone}`);
  });

  it('keeps a degree sign from an instrument export from turning into a Chinese character', () => {
    const buffer = Buffer.concat([
      Buffer.from('! Temp 25'),
      Buffer.from([0xb0]),
      Buffer.from(`C\r\n${touchstone}`),
    ]);
    expect(sniffText(buffer)).toBe(`! Temp 25°C\r\n${touchstone}`);
  });

  it('refuses binary, blank and empty content', () => {
    expect(sniffText(Buffer.from([0x41, 0x43, 0x31, 0x30, 0x00, 0x00, 0x01]))).toBeNull();
    expect(sniffText(Buffer.from([0x01, 0x02, 0x03, 0x41, 0x04, 0x05, 0x06]))).toBeNull();
    expect(sniffText(Buffer.from([0x9d, 0x81, 0x8f, 0x90, 0x41, 0x8d]))).toBeNull();
    expect(sniffText(Buffer.from(' \r\n\t'))).toBeNull();
    expect(sniffText(Buffer.alloc(0))).toBeNull();
  });
});

describe('reading an upload', () => {
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sniff-'));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const upload = (originalname: string, content: Buffer) => {
    const filePath = path.join(dir, originalname);
    fs.writeFileSync(filePath, content);
    return { path: filePath, size: content.length, originalname };
  };

  it('reads a text file from disk', async () => {
    const file = upload('filter.s2p', Buffer.from(touchstone));
    await expect(readSniffedText(file)).resolves.toEqual({ text: touchstone });
  });

  it('never opens a file too large to store as text', async () => {
    const size = 31 * 1024 * 1024;
    await expect(readSniffedText({ path: path.join(dir, 'missing'), size })).resolves.toEqual({
      text: null,
    });
  });

  describe('for a destination that holds nothing but text', () => {
    const rules = { s2p: { parse: true }, dwg: { parse: false } };
    const custom = (name: string, content: Buffer) => ({
      ...upload(name, content),
      mimetype: getCustomFileType(name.split('.').pop() ?? ''),
    });

    it('reads a format whose rule has reading on', async () => {
      const file = custom('ok.s2p', Buffer.from(touchstone));
      await expect(requireSniffedText(file, rules)).resolves.toEqual({ text: touchstone });
    });

    it('names a file that is not text', async () => {
      const file = custom('binary.s2p', Buffer.from([0x41, 0x00, 0x01]));
      await expect(requireSniffedText(file, rules)).rejects.toThrow(
        'Unable to extract text from "binary.s2p". It is not a text file;',
      );
    });

    it('says a file is too large rather than not text, without opening it', async () => {
      const file = {
        path: path.join(dir, 'missing'),
        size: 31 * 1024 * 1024,
        originalname: 'sweep.s2p',
        mimetype: getCustomFileType('s2p'),
      };
      await expect(requireSniffedText(file, rules)).rejects.toThrow(
        'Unable to extract text from "sweep.s2p". It is too large to keep as text;',
      );
    });

    it.each([
      ['reading is off', rules],
      ['the rule is gone', undefined],
    ])('refuses even a text file when %s', async (_reason, given) => {
      const file = custom('plan.dwg', Buffer.from(touchstone));
      await expect(requireSniffedText(file, given)).rejects.toThrow(
        'Unable to extract text from "plan.dwg". Reading .dwg files as text is turned off;',
      );
    });
  });
});
