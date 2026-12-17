import { Constants as AgentConstants } from '@librechat/agents';
import { TARS_SWITCH_TOOLS, TARS_AUDIT_RUNTIME_TOOLS } from 'librechat-data-provider';
import { ASK_USER_QUESTION_TOOL_NAME } from '~/agents/hitl/askUserQuestionTool';
import { buildHistoricalToolNames } from '~/agents/tools';

/**
 * The audit panel files a turn's tools under the switch that mounted them, by name. A tool
 * the runtime adds or renames would silently land under 其他工具, so add it to
 * `TARS_AUDIT_RUNTIME_TOOLS` (data-provider) when this fails.
 */
describe('TARS_AUDIT_RUNTIME_TOOLS', () => {
  const known = new Set(Object.values(TARS_AUDIT_RUNTIME_TOOLS).flat());

  it('covers every tool the code execution and skills switches mount', () => {
    const own = 'find_mcp_crm';
    const mounted = buildHistoricalToolNames({
      configuredToolNames: [own],
      toolOptions: { [own]: { defer_loading: true, allowed_callers: ['code_execution'] } },
      codeExecutionAvailable: true,
      skillsAvailable: true,
      skillFileAccessAvailable: true,
      skillAuthoringAvailable: true,
      deferredToolsAvailable: true,
      programmaticToolsAvailable: true,
      backgroundToolsAvailable: true,
    });
    mounted.delete(own);
    expect(mounted).toContain('run_tools_with_bash');
    expect(mounted).toContain('tool_search');
    expect([...mounted].filter((name) => !known.has(name))).toEqual([]);
  });

  it('keeps the names the agents SDK and the question tool use', () => {
    expect(TARS_AUDIT_RUNTIME_TOOLS.code).toEqual(
      expect.arrayContaining([
        AgentConstants.EXECUTE_CODE,
        AgentConstants.BASH_TOOL,
        AgentConstants.PROGRAMMATIC_TOOL_CALLING,
        AgentConstants.BASH_PROGRAMMATIC_TOOL_CALLING,
      ]),
    );
    expect(TARS_AUDIT_RUNTIME_TOOLS.skill).toEqual([AgentConstants.SKILL_TOOL]);
    expect(TARS_AUDIT_RUNTIME_TOOLS.support).toContain(ASK_USER_QUESTION_TOOL_NAME);
  });

  it('never claims a tool one of the TARS switches mounts', () => {
    const switched = Object.values(TARS_SWITCH_TOOLS).flat();
    expect(switched.filter((name) => known.has(name))).toEqual([]);
  });
});
