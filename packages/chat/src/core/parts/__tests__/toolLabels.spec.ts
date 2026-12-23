import { Constants } from 'librechat-data-provider';
import { parseToolName, getToolDisplayLabel, getToolFriendlyNameKeys } from '../toolLabels';

describe('parseToolName', () => {
  it('splits an MCP tool id into server + tool name', () => {
    const parsed = parseToolName('search_code_mcp_github');
    expect(parsed).toEqual({
      raw: 'search_code_mcp_github',
      mcpServer: 'github',
      toolName: 'search_code',
    });
  });

  it('handles an MCP id whose tool-name portion contains underscores', () => {
    const parsed = parseToolName('deeply_nested_sub_tool_mcp_some-server');
    expect(parsed.mcpServer).toBe('some-server');
    expect(parsed.toolName).toBe('deeply_nested_sub_tool');
  });

  it('returns empty mcpServer + friendlyKey for a known native tool', () => {
    const parsed = parseToolName('web_search');
    expect(parsed).toEqual({
      raw: 'web_search',
      mcpServer: '',
      toolName: 'web_search',
      friendlyKey: getToolFriendlyNameKeys().web_search,
    });
  });

  it('returns empty mcpServer + no friendlyKey for an unknown native tool', () => {
    const parsed = parseToolName('custom_tool');
    expect(parsed).toEqual({
      raw: 'custom_tool',
      mcpServer: '',
      toolName: 'custom_tool',
    });
  });

  it('handles an MCP id with an empty server segment (pathological)', () => {
    /** `<tool>_mcp_` with nothing after the delimiter — treat as MCP
     *  with an empty server name rather than falling through to the
     *  native-tool path, so the display logic can surface "broken" ids
     *  rather than silently showing the whole thing as a tool name. */
    const parsed = parseToolName('foo_mcp_');
    expect(parsed.mcpServer).toBe('');
    expect(parsed.toolName).toBe('foo');
  });
});

describe('getToolDisplayLabel', () => {
  const identityLocalize = (key: string): string => key;

  it('returns the MCP server name for an MCP tool', () => {
    expect(getToolDisplayLabel('search_code_mcp_github', identityLocalize)).toBe('github');
  });

  it("returns a labelled server's label, such as a Workflow server's project name", () => {
    const labels = new Map([['workflow_9093417d', 'Starter Project']]);
    expect(
      getToolDisplayLabel('tarsflow_mcp_workflow_9093417d', identityLocalize, undefined, labels),
    ).toBe('Starter Project');
    expect(getToolDisplayLabel('search_code_mcp_github', identityLocalize, undefined, labels)).toBe(
      'github',
    );
  });

  it('names the attachment reader rather than showing its tool id', () => {
    expect(getToolDisplayLabel('read_attachment_text', identityLocalize)).toBe(
      'com_ui_tool_name_read_attachment_text',
    );
  });

  it('returns the friendly translation key for a known native tool', () => {
    /** The identity-localize stub returns the translation key itself,
     *  which is what the real `useLocalize` would resolve at render time. */
    expect(getToolDisplayLabel('web_search', identityLocalize)).toBe(
      getToolFriendlyNameKeys().web_search,
    );
  });

  it('returns the code translation key for bash PTC tool calls', () => {
    expect(getToolDisplayLabel(Constants.BASH_PROGRAMMATIC_TOOL_CALLING, identityLocalize)).toBe(
      getToolFriendlyNameKeys()[Constants.BASH_PROGRAMMATIC_TOOL_CALLING],
    );
  });

  it('returns the code translation key for bash_tool calls', () => {
    expect(getToolDisplayLabel('bash_tool', identityLocalize)).toBe(
      getToolFriendlyNameKeys().bash_tool,
    );
  });

  it('uses the background task label for the native poll tool, not an MCP tool with that name', () => {
    expect(getToolDisplayLabel(Constants.CHECK_BACKGROUND_TASK, identityLocalize)).toBe(
      'com_ui_background_tasks',
    );
    expect(
      getToolDisplayLabel(
        `${Constants.CHECK_BACKGROUND_TASK}${Constants.mcp_delimiter}remote`,
        identityLocalize,
      ),
    ).toBe('remote');
  });

  it.each(['set_memory', 'delete_memory'])('returns a friendly memory label for %s', (toolName) => {
    expect(getToolDisplayLabel(toolName, identityLocalize)).toBe(
      getToolFriendlyNameKeys()[toolName],
    );
  });

  it.each(['custom_tool', 'toString', 'constructor', '__proto__'])(
    'returns the raw name for an unknown native tool called %s',
    (name) => {
      expect(getToolDisplayLabel(name, identityLocalize)).toBe(name);
    },
  );
});

describe('getToolDisplayLabel for pwc_tars plugin tools', () => {
  const localize = (key: string) => key;

  it('uses the display name the agent-builder listing reports', () => {
    const labels = new Map([['tars_plugin_python_exec', 'Python Calculator']]);
    expect(getToolDisplayLabel('tars_plugin_python_exec', localize, [], labels)).toBe(
      'Python Calculator',
    );
  });

  it('falls back to the plugin name as a title, never the raw tool id', () => {
    expect(getToolDisplayLabel('tars_plugin_text_stats', localize)).toBe('Text Stats');
    expect(getToolDisplayLabel('tars_plugin_python_exec', localize, [], new Map())).toBe(
      'Python Exec',
    );
  });

  it('is not mistaken for an MCP tool when the plugin name contains the delimiter', () => {
    expect(getToolDisplayLabel('tars_plugin_sync_mcp_logs', localize, ['logs'])).toBe(
      'Sync Mcp Logs',
    );
  });
});
