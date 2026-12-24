import http from 'http';
import type { AddressInfo } from 'net';
import { PAUSE, SPEECH, SILENCE, buildMp4 } from './aac.fixture';
import { transcribeWithGemini } from './transcribe';

jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), debug: jest.fn() },
}));

interface Captured {
  path?: string;
  key?: string;
  headers?: http.IncomingHttpHeaders;
  body?: {
    contents: Array<{
      parts: Array<{ text?: string; inline_data?: { mime_type: string; data: string } }>;
    }>;
    generationConfig: { temperature: number };
  };
}

describe('transcribeWithGemini', () => {
  let server: http.Server;
  let reply: unknown;
  let status = 200;
  const captured: Captured = {};
  /** When set, answers each request from its body instead of `reply`. */
  let respond: ((body: NonNullable<Captured['body']>) => unknown) | undefined;
  let requests = 0;
  let base: string;
  let allowed: string[];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        captured.path = req.url;
        captured.key = req.headers['x-goog-api-key'] as string;
        captured.headers = req.headers;
        const body: NonNullable<Captured['body']> = JSON.parse(raw);
        captured.body = body;
        requests++;
        const answer = respond ? respond(body) : reply;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(answer));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}/v1beta`;
    allowed = [`127.0.0.1:${port}`];
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    status = 200;
    respond = undefined;
    requests = 0;
  });

  const run = (mimeType = 'audio/mpeg') =>
    transcribeWithGemini({
      config: { url: base, apiKey: 'gemini-key', model: 'gemini-3.6-flash' },
      audio: Buffer.from('audio-bytes'),
      mimeType,
      transport: { allowedAddresses: allowed },
    });

  it('sends the audio inline with the transcription prompt and returns the text', async () => {
    reply = {
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: 'thinking…', thought: true }, { text: ' 北區業績 ' }] },
        },
      ],
    };

    await expect(run()).resolves.toBe('北區業績');
    expect(captured.path).toBe('/v1beta/models/gemini-3.6-flash:generateContent');
    expect(captured.key).toBe('gemini-key');
    const [prompt, audio] = captured.body?.contents[0].parts ?? [];
    expect(prompt.text).toContain('verbatim');
    expect(audio.inline_data).toEqual({
      mime_type: 'audio/mp3',
      data: Buffer.from('audio-bytes').toString('base64'),
    });
    expect(captured.body?.generationConfig.temperature).toBe(0);
  });

  it('refuses a transcript cut at the output limit', async () => {
    reply = {
      candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'partial' }] } }],
    };
    await expect(run()).rejects.toThrow('output limit');
  });

  it('reports a blocked or empty reply instead of an empty transcript', async () => {
    reply = { promptFeedback: { blockReason: 'SAFETY' } };
    await expect(run()).rejects.toThrow('SAFETY');
    reply = { candidates: [{ finishReason: 'STOP', content: { parts: [] } }] };
    await expect(run()).rejects.toThrow('empty transcript');
  });

  it('surfaces an API error', async () => {
    status = 400;
    reply = { error: { message: 'Unsupported MIME type' } };
    await expect(run('audio/webm')).rejects.toThrow('400');
  });

  it('asks again when a reply comes back empty, and says why when it stays empty', async () => {
    const empty = { candidates: [{ finishReason: 'MALFORMED_RESPONSE' }] };
    respond = () =>
      requests === 1
        ? empty
        : { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '第二次' }] } }] };
    await expect(run()).resolves.toBe('第二次');
    expect(requests).toBe(2);

    requests = 0;
    respond = () => empty;
    await expect(run()).rejects.toThrow('empty transcript (MALFORMED_RESPONSE)');
    expect(requests).toBe(2);
  });

  it('does not repeat a request the API refused', async () => {
    status = 400;
    reply = { error: { message: 'bad request' } };
    await expect(run()).rejects.toThrow('400');
    expect(requests).toBe(1);
  });

  describe('with segmentSeconds', () => {
    const transcribe = (audio: Buffer, mimeType = 'video/mp4') =>
      transcribeWithGemini({
        config: { url: base, apiKey: 'k', model: 'gemini-3.6-flash', segmentSeconds: 60 },
        audio,
        mimeType,
        transport: { allowedAddresses: allowed },
      });
    const answerWith = (text: string) => ({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    });

    it('sends the soundtrack in segments and joins the replies in order', async () => {
      const seen: string[] = [];
      respond = (body) => {
        const inline = body.contents[0].parts[1].inline_data;
        seen.push(inline?.mime_type ?? '');
        /** Every frame is filled with the number of its part, and a segment ends in that part's pause. */
        const [minute] = Buffer.from(inline?.data ?? '', 'base64').subarray(-1);
        return answerWith(minute === 1 ? '[NO_SPEECH]' : `第${minute}段`);
      };
      const mp4 = buildMp4([0, 1, 2].map((part) => [...SPEECH(57, part), ...PAUSE(1, part)]));
      await expect(transcribe(mp4)).resolves.toBe('第0段\n第2段');
      expect(new Set(seen)).toEqual(new Set(['audio/aac']));
    });

    it('sends the gateway headers with every segment', async () => {
      const customers: unknown[] = [];
      respond = () => {
        customers.push(captured.headers?.['x-litellm-customer-id']);
        return answerWith('段落');
      };
      await transcribeWithGemini({
        config: {
          url: base,
          apiKey: 'shared-key',
          model: 'gemini-3.6-flash',
          segmentSeconds: 60,
          headers: { 'x-litellm-customer-id': 'tars-7', 'x-goog-api-key': 'overridden' },
        },
        audio: buildMp4([0, 1].map((part) => [...SPEECH(57, part), ...PAUSE(1, part)])),
        mimeType: 'video/mp4',
        transport: { allowedAddresses: allowed },
      });
      expect(customers).toEqual(['tars-7', 'tars-7']);
      expect(captured.key).toBe('shared-key');
    });

    it('reports a recording with no speech without asking Gemini about silence', async () => {
      await expect(transcribe(buildMp4([SILENCE(120)]))).rejects.toThrow('No speech found');
      expect(requests).toBe(0);
    });

    it('sends a file it cannot split whole', async () => {
      reply = answerWith('整份');
      const audio = Buffer.from('not an mp4 at all');
      await expect(transcribe(audio, 'audio/webm')).resolves.toBe('整份');
      expect(captured.body?.contents[0].parts[1].inline_data).toEqual({
        mime_type: 'audio/webm',
        data: audio.toString('base64'),
      });
    });
  });
});
