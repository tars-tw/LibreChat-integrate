/**
 * TARS rebase guard for personal API keys: lists every backend file that reads or stores one, and
 * every credential in the tool manifest a user may still save. When upstream adds one, this fails.
 * Check that a new file skips the providers of `isTarsManagedKey` while TARS is configured, or that
 * a new credential is not a key to an OpenAI, Anthropic or Gemini model (`TARS_KEYED_AUTH_FIELDS`
 * refuses those), then add it.
 */
import fs from 'fs';
import path from 'path';
import type { TPlugin } from 'librechat-data-provider';
import type { Request, Response } from 'express';
import { rejectTarsManagedToolKey } from './keys';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const ROOTS = ['api/app', 'api/server', 'packages/api/src'];
const TOOL_MANIFEST = 'api/app/clients/tools/manifest.json';
const SOURCE_FILE = /(?<!\.(?:spec|test|d))\.[jt]s$/;
const KEY_CALL = /(?<!function )\b(?:getUserKey|getUserKeyValues|updateUserKey)(?:\?\.)?\(/;

const KNOWN_FILES = [
  'packages/api/src/agents/host/secret.ts',
  'packages/api/src/apiKeys/user.ts',
  'packages/api/src/endpoints/anthropic/initialize.ts',
  'packages/api/src/endpoints/bedrock/initialize.ts',
  'packages/api/src/endpoints/config/defaults.ts',
  'packages/api/src/endpoints/config/models.ts',
  'packages/api/src/endpoints/custom/initialize.ts',
  'packages/api/src/endpoints/google/initialize.ts',
  'packages/api/src/endpoints/openai/initialize.ts',
  'packages/api/src/endpoints/tokenConfig.ts',
  'packages/api/src/files/archive.ts',
];

/** Credentials of services other than the three providers. */
const KNOWN_TOOL_FIELDS = [
  'AZURE_AI_SEARCH_API_KEY',
  'AZURE_AI_SEARCH_INDEX_NAME',
  'AZURE_AI_SEARCH_SERVICE_ENDPOINT',
  'FLUX_API_KEY',
  'GOOGLE_CSE_ID',
  'GOOGLE_SEARCH_API_KEY',
  'OPENWEATHER_API_KEY',
  'SD_WEBUI_URL',
  'TAVILY_API_KEY',
  'TRAVERSAAL_API_KEY',
  'WOLFRAM_APP_ID',
];

const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

function filesCallingKeyMethods(root: string): string[] {
  return fs
    .readdirSync(path.join(REPO_ROOT, root), { recursive: true, encoding: 'utf8' })
    .filter((file) => SOURCE_FILE.test(file) && !file.includes('node_modules'))
    .map((file) => path.posix.join(root, file.split(path.sep).join('/')))
    .filter((file) => KEY_CALL.test(read(file)));
}

function toolFields(): string[] {
  const tools: TPlugin[] = JSON.parse(read(TOOL_MANIFEST));
  return tools.flatMap(({ authConfig }) =>
    (authConfig ?? []).flatMap(({ authField }) => authField.split('||')),
  );
}

function canSave(field: string): boolean {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
  const next = jest.fn();
  const body = { action: 'install', auth: { [field]: 'key' } };
  rejectTarsManagedToolKey({ body } as Request, res, next);
  return next.mock.calls.length > 0;
}

describe('personal API key readers and writers', () => {
  afterEach(() => {
    delete process.env.TARS_AUTH_URL;
  });

  it('are only the files already checked against isTarsManagedKey', () => {
    expect(ROOTS.flatMap(filesCallingKeyMethods).sort()).toEqual(KNOWN_FILES);
  });

  it('save only the tool credentials of other services', () => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    expect(toolFields().filter(canSave).sort()).toEqual(KNOWN_TOOL_FIELDS);
  });
});
