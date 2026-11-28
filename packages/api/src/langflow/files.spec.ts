import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import { TARS_WORKFLOW_FILES_ARGUMENT } from 'librechat-data-provider';
import { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TarsDataFileRef } from '~/tars/files/sign';
import type { TarsTurnFiles } from '~/tars/files/turn';
import type { WorkflowFileRef } from './files';
import { attachWorkflowFiles, selectWorkflowFiles, withWorkflowFiles } from './files';
import { verifyTarsFileSignature } from '~/tars/files/sign';

const turnFiles = (attachments: TarsTurnFiles['attachments']): TarsTurnFiles => ({
  dataFiles: [],
  textFiles: [],
  providerFiles: [],
  imageFiles: [],
  otherFiles: [],
  requestFileIds: [],
  attachments,
  loadFileInput: async () => '',
  readAttachmentText: async () => null,
  readableFileIds: new Set(),
  generatedFilesContext: null,
});

const SPECS = turnFiles([
  { id: 'doc-2s', filename: 'M14D5121632A(2S).pdf' },
  { id: 'audio-1', filename: 'memo.mp3' },
  { id: 'doc-2m', filename: 'M14D5121632A(2M).pdf' },
]);

type Received = { input_value?: string; [TARS_WORKFLOW_FILES_ARGUMENT]?: TarsDataFileRef[] };

function flowTool(serverName = 'workflow') {
  const received: Received[] = [];
  const tool = Object.assign(
    new DynamicStructuredTool({
      name: `compare_mcp_${serverName}`,
      description: 'A Langflow flow',
      schema: z.object({ input_value: z.string() }),
      func: async (input) => {
        received.push(input as Received);
        return 'done';
      },
    }),
    { mcp: true, mcpRawServerName: serverName },
  );
  return { tool, received };
}

beforeEach(() => {
  process.env.JWT_SECRET = 'workflow-files-secret';
});

afterEach(() => {
  jest.restoreAllMocks();
});

const WORKBOOKS = turnFiles([
  { id: 'sales-1', filename: '業績.xlsx' },
  { id: 'legacy-1', filename: '舊報表.xls' },
  { id: 'doc-2s', filename: 'M14D5121632A(2S).pdf' },
]);

const ids = (files: { id: string }[]) => files.map((file) => file.id);

describe('selectWorkflowFiles', () => {
  it('keeps the attachments a flow reads, in turn order, up to the cap', () => {
    expect(ids(selectWorkflowFiles(SPECS, 10).files)).toEqual(['doc-2s', 'doc-2m']);
    expect(ids(selectWorkflowFiles(SPECS, 1).files)).toEqual(['doc-2s']);
    expect(selectWorkflowFiles(undefined, 10)).toEqual({ files: [], skipped: [] });
  });

  it('says why each left-out attachment stayed behind', () => {
    const { skipped } = selectWorkflowFiles(SPECS, 1);
    expect(skipped.map(({ file, reason }) => [file.id, reason])).toEqual([
      ['audio-1', 'unsupported_type'],
      ['doc-2m', 'over_max_files'],
    ]);
  });

  it('sends Excel workbooks only when spreadsheets are enabled', () => {
    const off = selectWorkflowFiles(WORKBOOKS, 10);
    expect(ids(off.files)).toEqual(['doc-2s']);
    expect(off.skipped.map(({ reason }) => reason)).toEqual([
      'spreadsheets_disabled',
      'spreadsheets_disabled',
    ]);
    expect(ids(selectWorkflowFiles(WORKBOOKS, 10, { spreadsheets: true }).files)).toEqual([
      'sales-1',
      'legacy-1',
      'doc-2s',
    ]);
  });
});

describe('withWorkflowFiles', () => {
  const ref = { id: 'doc-2s', filename: 'a.pdf', path: '/api/tars/files/doc-2s?s=workflow' };

  it('replaces whatever the model put in the reserved argument', () => {
    const forged = { input_value: 'hi', [TARS_WORKFLOW_FILES_ARGUMENT]: [{ path: '/etc/passwd' }] };
    expect(withWorkflowFiles(forged, [ref])).toEqual({
      input_value: 'hi',
      [TARS_WORKFLOW_FILES_ARGUMENT]: [ref],
    });
    expect(withWorkflowFiles(forged, [])).toEqual({ input_value: 'hi' });
  });

  it('leaves non-object arguments alone', () => {
    expect(withWorkflowFiles('plain', [ref])).toBe('plain');
  });
});

describe('attachWorkflowFiles', () => {
  it("sends the turn's attachments as workflow-scoped references the model never produced", async () => {
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], { getTurnFiles: () => SPECS, userId: 'user-1' });

    await tool.invoke({ input_value: '列出兩份檔案的63BGA比對表' });

    const [args] = received;
    expect(args.input_value).toBe('列出兩份檔案的63BGA比對表');
    const refs = args[TARS_WORKFLOW_FILES_ARGUMENT] ?? [];
    expect(refs.map((ref) => ref.filename)).toEqual([
      'M14D5121632A(2S).pdf',
      'M14D5121632A(2M).pdf',
    ]);
    const url = new URL(refs[0].path, 'http://librechat.test');
    expect(
      verifyTarsFileSignature({
        scope: 'workflow',
        fileId: 'doc-2s',
        userId: url.searchParams.get('u') ?? '',
        expires: Number(url.searchParams.get('exp')),
        signature: url.searchParams.get('sig') ?? '',
      }),
    ).toBe(true);
  });

  it("sends them to a project's own Workflow server too", async () => {
    const { tool, received } = flowTool('workflow_1a2b3c4d');
    attachWorkflowFiles([tool], { getTurnFiles: () => SPECS, userId: 'user-1' });

    await tool.invoke({ input_value: 'go' });

    expect(received[0][TARS_WORKFLOW_FILES_ARGUMENT]).toHaveLength(2);
  });

  it('reads the turn files when the flow is called, not when the tool loads', async () => {
    const { tool, received } = flowTool();
    const turn: { files?: TarsTurnFiles } = {};
    attachWorkflowFiles([tool], { getTurnFiles: () => turn.files, userId: 'user-1' });
    turn.files = SPECS;

    await tool.invoke({ input_value: 'go' });

    expect(received[0][TARS_WORKFLOW_FILES_ARGUMENT]).toHaveLength(2);
  });

  it('adds nothing without attachments, when disabled, or for other MCP servers', async () => {
    const empty = flowTool();
    const disabled = flowTool();
    const other = flowTool('tars_erp');
    attachWorkflowFiles([empty.tool], { getTurnFiles: () => turnFiles([]), userId: 'user-1' });
    attachWorkflowFiles([disabled.tool], {
      getTurnFiles: () => SPECS,
      userId: 'user-1',
      config: { enabled: false },
    });
    attachWorkflowFiles([other.tool], { getTurnFiles: () => SPECS, userId: 'user-1' });

    await Promise.all(
      [empty, disabled, other].map(({ tool }) => tool.invoke({ input_value: 'go' })),
    );

    for (const { received } of [empty, disabled, other]) {
      expect(received[0]).toEqual({ input_value: 'go' });
    }
  });

  it('tags every reference with the tool call, on the reference and its path', async () => {
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], { getTurnFiles: () => WORKBOOKS, userId: 'user-1' });

    await tool.invoke({
      id: 'call_excel_1',
      name: tool.name,
      args: { input_value: '各區業績加總' },
      type: 'tool_call',
    });

    const refs = (received[0][TARS_WORKFLOW_FILES_ARGUMENT] ?? []) as WorkflowFileRef[];
    expect(refs.map((ref) => ref.filename)).toEqual([
      '業績.xlsx',
      '舊報表.xls',
      'M14D5121632A(2S).pdf',
    ]);
    for (const ref of refs) {
      expect(ref.call).toBe('call_excel_1');
      expect(new URL(ref.path, 'http://librechat.test').searchParams.get('c')).toBe('call_excel_1');
    }
  });

  it('logs what it sent and what it left out, with the call', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const { tool } = flowTool();
    attachWorkflowFiles([tool], {
      getTurnFiles: () => WORKBOOKS,
      userId: 'user-1',
      config: { spreadsheets: false },
    });

    await tool.invoke({
      id: 'call_log_1',
      name: tool.name,
      args: { input_value: 'go' },
      type: 'tool_call',
    });

    expect(info).toHaveBeenCalledWith(
      expect.stringMatching(
        /call=call_log_1 .*sending 1 attachment\(s\): doc-2s:M14D5121632A\(2S\)\.pdf/,
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('sales-1:業績.xlsx(spreadsheets_disabled)'),
    );
  });

  it('mints a call id for the logs when the run hands the tool no tool call', async () => {
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], { getTurnFiles: () => SPECS, userId: 'user-1' });

    await tool.invoke({ input_value: 'go' });

    const refs = (received[0][TARS_WORKFLOW_FILES_ARGUMENT] ?? []) as WorkflowFileRef[];
    expect(refs).toHaveLength(2);
    const [{ call }] = refs;
    expect(call).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    for (const ref of refs) {
      expect(ref.call).toBe(call);
      expect(new URL(ref.path, 'http://librechat.test').searchParams.get('c')).toBe(call);
    }
  });

  it('reports attachments it could not sign rather than dropping them silently', async () => {
    delete process.env.JWT_SECRET;
    const error = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], { getTurnFiles: () => SPECS, userId: 'user-1' });

    await tool.invoke({ input_value: 'go' });

    expect(received[0]).toEqual({ input_value: 'go' });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('JWT_SECRET is not set'));
  });

  it('keeps schema defaults when config keys are explicitly undefined', async () => {
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], {
      getTurnFiles: () => WORKBOOKS,
      userId: 'user-1',
      config: { enabled: undefined, maxFiles: undefined, spreadsheets: undefined },
    });

    await tool.invoke({ input_value: 'go' });

    const refs = (received[0][TARS_WORKFLOW_FILES_ARGUMENT] ?? []) as WorkflowFileRef[];
    expect(refs.map((ref) => ref.id)).toEqual(['sales-1', 'legacy-1', 'doc-2s']);
  });

  it('falls back to a UUID for untrusted toolCall.id values and flattens log newlines', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], {
      getTurnFiles: () => turnFiles([{ id: 'doc-nl', filename: 'line1\r\nline2.pdf' }]),
      userId: 'user-1',
    });

    for (const badId of ['bad-\uD800-id', 'call\nforged', 'has space', 'a/b', 'c'.repeat(129)]) {
      await tool.invoke({
        id: badId,
        name: tool.name,
        args: { input_value: 'go' },
        type: 'tool_call',
      });
    }

    for (const callArgs of received) {
      const refs = (callArgs[TARS_WORKFLOW_FILES_ARGUMENT] ?? []) as WorkflowFileRef[];
      expect(refs[0].call).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    }
    const line = String(info.mock.calls[0][0]);
    expect(line).toContain('doc-nl:line1 line2.pdf');
    expect(line).not.toMatch(/[\r\n]/);
  });

  it('runs the flow without files and strips forged refs when attachment prep throws', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    const { tool, received } = flowTool();
    attachWorkflowFiles([tool], {
      getTurnFiles: () => {
        throw new Error('boom');
      },
      userId: 'user-1',
    });

    const forged = {
      input_value: 'go',
      [TARS_WORKFLOW_FILES_ARGUMENT]: [{ id: 'forged', filename: 'x.xlsx', path: '/evil' }],
    };
    await tool.func(forged);

    expect(received[0]).toEqual({ input_value: 'go' });
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('could not attach files; running without them'),
      expect.any(Error),
    );
  });
});
