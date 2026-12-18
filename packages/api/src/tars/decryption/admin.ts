import type {
  TTarsDecryptHealthResult,
  TTarsDecryptLogPage,
  TTarsDecryptSettings,
  TTarsDecryptSettingsInput,
  TTarsDecryptTestResult,
  TTarsDecryptUserSetting,
  TTarsDecryptUserSettingInput,
  TTarsDecryptVariable,
} from 'librechat-data-provider';
import type { TarsAccessEnvelope } from '../client';
import { getTarsBaseUrl, isTarsConfigured, tarsFetch, TarsRequestError } from '../client';
import { invalidateTarsDecryptionPolicyCache } from './policy';
import { signTarsBearer } from '../bearer';

const ADMIN_BASE = '/api/file_decryption';

function unwrapEnvelope<T>(payload: TarsAccessEnvelope<T> | T): T {
  if (payload != null && typeof payload === 'object' && 'data' in payload && 'success' in payload) {
    return (payload as TarsAccessEnvelope<T>).data as T;
  }
  return payload as T;
}

export async function fetchTarsFileDecryptionConfig(tarsId: string): Promise<TTarsDecryptSettings> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptSettings>>(`${ADMIN_BASE}/config`, {
    asUser: tarsId,
  });
  return unwrapEnvelope(res);
}

export async function saveTarsFileDecryptionConfig(
  tarsId: string,
  payload: TTarsDecryptSettingsInput,
): Promise<TTarsDecryptSettings> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptSettings>>(`${ADMIN_BASE}/config`, {
    method: 'PUT',
    asUser: tarsId,
    body: payload as Record<string, unknown>,
  });
  invalidateTarsDecryptionPolicyCache();
  return unwrapEnvelope(res);
}

export async function fetchTarsFileDecryptionVariables(
  tarsId: string,
): Promise<TTarsDecryptVariable[]> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptVariable[]>>(
    `${ADMIN_BASE}/variables`,
    {
      asUser: tarsId,
    },
  );
  return unwrapEnvelope(res) ?? [];
}

export async function testTarsFileDecryptionHealth(
  tarsId: string,
  payload: TTarsDecryptSettingsInput,
): Promise<TTarsDecryptHealthResult> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptHealthResult>>(
    `${ADMIN_BASE}/test-health`,
    {
      method: 'POST',
      asUser: tarsId,
      body: payload as Record<string, unknown>,
      timeoutMs: 65_000,
    },
  );
  return unwrapEnvelope(res);
}

/**
 * Uploads a sample file to pwc_tars's admin test-decrypt endpoint.
 * Uses `fetch` + `FormData` directly because `tarsFetch` only sends JSON bodies.
 */
export async function testTarsFileDecryptionUpload(
  tarsId: string,
  file: { buffer: Buffer; filename: string; mimetype: string },
  draftConfigJson?: string,
): Promise<TTarsDecryptTestResult> {
  const endpoint = `${ADMIN_BASE}/test-decrypt`;
  if (!isTarsConfigured()) {
    throw new TarsRequestError(503, endpoint, 'TARS_AUTH_URL is not configured');
  }
  const baseUrl = getTarsBaseUrl();
  const jwtSecret = process.env.TARS_JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new TarsRequestError(503, endpoint, 'TARS_JWT_SECRET is not configured');
  }

  const form = new FormData();
  const blob = new Blob([new Uint8Array(file.buffer)], {
    type: file.mimetype || 'application/octet-stream',
  });
  form.append('file', blob, file.filename || 'test.bin');
  if (draftConfigJson) {
    form.append('config', draftConfigJson);
  }

  const token = signTarsBearer(tarsId, jwtSecret);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
      redirect: 'manual',
    });
    const parsed = (await response.json().catch(() => null)) as {
      data?: TTarsDecryptTestResult;
      message?: string;
      error?: string;
    } | null;
    if (!response.ok || !parsed?.data) {
      throw new TarsRequestError(
        response.ok ? 502 : response.status,
        endpoint,
        parsed?.message ??
          parsed?.error ??
          `pwc_tars test-decrypt returned HTTP ${response.status}`,
      );
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof TarsRequestError) {
      throw error;
    }
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const rawMessage = error instanceof Error ? error.message : String(error);
    throw new TarsRequestError(
      isAbort ? 504 : 502,
      endpoint,
      isAbort ? 'pwc_tars test-decrypt timed out' : rawMessage,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTarsFileDecryptionLogs(
  tarsId: string,
  query: {
    page?: number;
    page_size?: number;
    status?: string;
    source_channel?: string;
    search?: string;
  },
): Promise<TTarsDecryptLogPage> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptLogPage>>(`${ADMIN_BASE}/logs`, {
    asUser: tarsId,
    query,
  });
  return unwrapEnvelope(res) ?? { items: [], total: 0, page: 1, page_size: 20 };
}

export async function fetchTarsFileDecryptionUserSettings(
  tarsId: string,
): Promise<TTarsDecryptUserSetting> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptUserSetting>>(
    `${ADMIN_BASE}/user-settings`,
    {
      asUser: tarsId,
    },
  );
  return unwrapEnvelope(res);
}

export async function saveTarsFileDecryptionUserSettings(
  tarsId: string,
  payload: TTarsDecryptUserSettingInput,
): Promise<TTarsDecryptUserSetting> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptUserSetting>>(
    `${ADMIN_BASE}/user-settings`,
    {
      method: 'PUT',
      asUser: tarsId,
      body: payload as Record<string, unknown>,
    },
  );
  return unwrapEnvelope(res);
}

export async function clearTarsFileDecryptionUserSettings(
  tarsId: string,
): Promise<TTarsDecryptUserSetting> {
  const res = await tarsFetch<TarsAccessEnvelope<TTarsDecryptUserSetting>>(
    `${ADMIN_BASE}/user-settings`,
    {
      method: 'DELETE',
      asUser: tarsId,
    },
  );
  return unwrapEnvelope(res);
}
