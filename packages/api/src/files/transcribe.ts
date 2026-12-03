import axios from 'axios';
import { logger } from '@librechat/data-schemas';
import type { AxiosRequestConfig } from 'axios';
import { applySSRFSafeAgentIfDirect } from '~/auth/agent';
import { applyAxiosProxyConfig } from '~/utils/proxy';
import { splitMp4Audio } from './aac';

const DEFAULT_GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta';
/** One request may carry a whole recording; a long one takes minutes to transcribe. */
const TRANSCRIBE_TIMEOUT_MS = 5 * 60 * 1000;
/** Room for a long verbatim transcript; a reply cut at this limit is refused, not returned. */
const MAX_OUTPUT_TOKENS = 65_536;

/** pwc_tars's `INSTRUCTION_AUDIO_TRANSCRIPTION`, so both hosts transcribe alike. */
const TRANSCRIPTION_PROMPT =
  'Generate a verbatim, word-for-word transcript of the speech in the audio. ' +
  'Output Traditional Chinese for Chinese speech and keep other languages as spoken. ' +
  'Return only the transcript without any commentary or formatting.';

/** Without the last two sentences Gemini translates some segments, and invents speech for silence. */
const NO_SPEECH = '[NO_SPEECH]';
const SEGMENT_PROMPT =
  `${TRANSCRIPTION_PROMPT} Never translate, summarize or skip anything. ` +
  `If nobody speaks in the audio, reply with exactly ${NO_SPEECH}.`;

/** Enough for a two-hour recording in two rounds without tripping a per-minute quota. */
const MAX_PARALLEL_SEGMENTS = 6;
/** Gemini now and then answers a valid recording with nothing (`MALFORMED_RESPONSE`). */
const MAX_ATTEMPTS = 2;

/** The audio types Gemini names differently from what browsers upload. */
const GEMINI_AUDIO_MIME: Record<string, string> = {
  'audio/mpeg': 'audio/mp3',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-flac': 'audio/flac',
};

export interface GeminiSttConfig {
  /** API base; defaults to the public Generative Language API. */
  url?: string;
  apiKey: string;
  model: string;
  /** Split an MP4/M4A soundtrack into segments of this length; unset sends every file whole. */
  segmentSeconds?: number;
  /** Extra request headers (the LiteLLM gateway's user and app tags). */
  headers?: Record<string, string>;
}

export interface GeminiTranscriptionInput {
  config: GeminiSttConfig;
  audio: Buffer;
  mimeType: string;
  /** Section-level SSRF exemptions, as for the other STT providers. */
  allowedAddresses?: string[];
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
}

interface GeminiRequest {
  url: string;
  options: AxiosRequestConfig;
}

interface GeminiAudio {
  audio: Buffer;
  mimeType: string;
  prompt: string;
}

/** A reply that may well succeed when asked again: nothing came back, or the API was busy. */
class RetryableTranscriptionError extends Error {}

function isRetryable(error: unknown): boolean {
  if (error instanceof RetryableTranscriptionError) {
    return true;
  }
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 429 || (status != null && status >= 500);
}

async function requestTranscript(
  { url, options }: GeminiRequest,
  { audio, mimeType, prompt }: GeminiAudio,
): Promise<string> {
  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: GEMINI_AUDIO_MIME[mimeType] ?? mimeType,
              data: audio.toString('base64'),
            },
          },
        ],
      },
    ],
    generationConfig: { temperature: 0, maxOutputTokens: MAX_OUTPUT_TOKENS },
  };
  const { data } = await axios.post<GeminiResponse>(url, body, options);
  const candidate = data?.candidates?.[0];
  if (!candidate) {
    const reason = data?.promptFeedback?.blockReason;
    throw new Error(`Gemini returned no transcript${reason ? ` (${reason})` : ''}`);
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new Error('The transcript exceeded the Gemini output limit; shorten the recording');
  }
  const text = (candidate.content?.parts ?? [])
    .filter((part) => part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
  if (!text) {
    throw new RetryableTranscriptionError(
      `Gemini returned an empty transcript (${candidate.finishReason ?? 'no finish reason'})`,
    );
  }
  return text;
}

async function transcribeWithRetry(request: GeminiRequest, input: GeminiAudio): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const startedAt = Date.now();
    try {
      return await requestTranscript(request, input);
    } catch (error) {
      const retrying = attempt < MAX_ATTEMPTS && isRetryable(error);
      logger.warn(
        `[STT] Gemini attempt ${attempt} failed after ${Math.round((Date.now() - startedAt) / 1000)}s` +
          `${retrying ? ', retrying' : ''}: ${(error as Error).message}`,
      );
      if (!retrying) {
        throw error;
      }
    }
  }
}

/** In order, whatever order they finish in; one segment that fails fails the recording. */
async function transcribeSegments(request: GeminiRequest, segments: Buffer[]): Promise<string> {
  const texts: string[] = new Array(segments.length).fill('');
  let next = 0;
  let failed = false;
  const work = async () => {
    while (next < segments.length && !failed) {
      const index = next++;
      try {
        const text = await transcribeWithRetry(request, {
          audio: segments[index],
          mimeType: 'audio/aac',
          prompt: SEGMENT_PROMPT,
        });
        texts[index] = text === NO_SPEECH ? '' : text;
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_SEGMENTS, segments.length) }, work));
  return texts.filter(Boolean).join('\n');
}

/**
 * Transcribes audio with a Gemini model through `generateContent`: Gemini has no
 * transcription endpoint, it listens to the audio and writes the transcript. Thought
 * parts are dropped, and a reply truncated at the output limit is refused rather than
 * returned as if it were the whole recording. With `segmentSeconds`, an MP4 or M4A goes as
 * segments of its soundtrack, in parallel: a long recording sent whole takes minutes, loses
 * or translates parts of the speech, and sometimes comes back empty.
 */
export async function transcribeWithGemini({
  config,
  audio,
  mimeType,
  allowedAddresses,
}: GeminiTranscriptionInput): Promise<string> {
  const base = (config.url || DEFAULT_GEMINI_URL).replace(/\/+$/, '');
  const url = `${base}/models/${encodeURIComponent(config.model)}:generateContent`;
  const options: AxiosRequestConfig = {
    headers: {
      ...config.headers,
      'Content-Type': 'application/json',
      'x-goog-api-key': config.apiKey,
    },
    timeout: TRANSCRIBE_TIMEOUT_MS,
  };
  applyAxiosProxyConfig(options, url);
  applySSRFSafeAgentIfDirect(options, url, allowedAddresses);
  const request = { url, options };

  const segments = config.segmentSeconds ? splitMp4Audio(audio, config.segmentSeconds) : undefined;
  if (!segments) {
    return transcribeWithRetry(request, { audio, mimeType, prompt: TRANSCRIPTION_PROMPT });
  }
  logger.debug(`[STT] Transcribing ${segments.length} soundtrack segment(s) with Gemini`);
  const text = await transcribeSegments(request, segments);
  if (!text) {
    throw new Error('No speech found in the recording');
  }
  return text;
}
