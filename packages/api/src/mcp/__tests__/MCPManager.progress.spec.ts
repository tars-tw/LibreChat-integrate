/**
 * Seam guard for `maxTotalTimeout`, the name this fork gave the bound on a whole tool call before
 * upstream added `maxTimeout` (with the progress handling in `~/mcp/deadline`, covered by
 * `progress.integration.test.ts`). Workflow servers are still configured with the earlier name, so
 * `MCPConnection` must keep reading it: without it a flow that reports progress is cut off at the
 * default ten minutes instead of the configured bound.
 */
import type * as t from '~/mcp/types';
import { DEFAULT_MAX_TOOL_TIMEOUT } from '~/mcp/deadline';
import { MCPConnection } from '~/mcp/connection';

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const serverConfig: t.StreamableHTTPOptions = {
  type: 'streamable-http',
  url: 'https://langflow.example.com/api/v1/tars/mcp',
};

const connect = (timeouts: Pick<t.MCPOptions, 'timeout' | 'maxTimeout' | 'maxTotalTimeout'>) =>
  new MCPConnection({
    serverName: 'workflow_project',
    serverConfig: { ...serverConfig, ...timeouts },
    useSSRFProtection: false,
  });

describe('server timeouts on MCPConnection', () => {
  it('bounds a whole tool call by maxTotalTimeout', () => {
    const connection = connect({ timeout: 60_000, maxTotalTimeout: 1_800_000 });
    expect(connection.timeout).toBe(60_000);
    expect(connection.maxTimeout).toBe(1_800_000);
  });

  it('prefers maxTimeout when both are set', () => {
    expect(connect({ maxTimeout: 900_000, maxTotalTimeout: 1_800_000 }).maxTimeout).toBe(900_000);
  });

  it('falls back to the default bound when neither is set', () => {
    expect(connect({ timeout: 60_000 }).maxTimeout).toBe(DEFAULT_MAX_TOOL_TIMEOUT);
  });
});
