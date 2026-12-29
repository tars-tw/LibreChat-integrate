import { Constants, tarsScenarioVerdictOf } from 'librechat-data-provider';
import type {
  TTarsDesignerCase,
  TTarsScenarioGap,
  TTarsScenarioSpec,
  TTarsScenarioTest,
  TTarsDesignerCheck,
  TTarsDesignerReport,
} from 'librechat-data-provider';
import type { DesignerContext, DesignerRun } from './types';

const ANSWER_CHARS = 1200;

/** Statuses a retry cannot fix: the caller, the billing or the configuration is wrong. */
const ENVIRONMENT_STATUSES = new Set([401, 402, 403]);

/** Spacing, digit grouping and markdown emphasis are how an answer is written, not what it says. */
export const normalizeAnswer = (text: string): string => text.replace(/[\s*`,，]/g, '');

const includesPhrase = (haystack: string, phrase: string): boolean =>
  haystack.includes(normalizeAnswer(phrase));

/** A whole number or decimal, with or without digit grouping, and nothing else. */
const NUMBER_PHRASE = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/;

/** Every number written in a text, each taken whole: `2019` is one number, not a `19`. */
const NUMBERS_IN_TEXT = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

const toNumber = (written: string): number => Number(written.replace(/,/g, ''));

const numbersIn = (text: string): number[] => (text.match(NUMBERS_IN_TEXT) ?? []).map(toNumber);

const SHOWN_NUMBERS = 12;

/**
 * Whether an answer says what a phrase asks for. A phrase that is only a number is compared by
 * value against the numbers the answer gives, so `19` is found in "19 筆" and "19.0" and not in
 * "2019" or "119"; any other phrase is looked for as text.
 */
const checkPhrase = (answer: string, phrase: string): { found: boolean; detail?: string } => {
  const expected = phrase.trim();
  if (!NUMBER_PHRASE.test(expected)) {
    return { found: includesPhrase(normalizeAnswer(answer), phrase) };
  }
  const given = numbersIn(answer);
  const shown = [...new Set(given)].slice(0, SHOWN_NUMBERS).join('、');
  return {
    found: given.includes(toNumber(expected)),
    detail: given.length > 0 ? `答案中的數值：${shown}` : '答案中沒有數值',
  };
};

/**
 * Whether a run called the tool a test names. An MCP tool or a flow is known to whoever wrote
 * the test by its own name, and to the run by that name with its server appended.
 */
const calledTool = (called: Set<string>, name: string): boolean =>
  called.has(name) ||
  [...called].some((key) => key.startsWith(`${name}${Constants.mcp_delimiter}`));

/** Checks one finished run against what its test case expects. Pure. */
export function checkDesignerRun(
  test: TTarsScenarioTest,
  run: DesignerRun,
  expectsTools: boolean,
): TTarsDesignerCheck[] {
  const called = new Set(run.toolCalls.map((call) => call.name));
  const checks: TTarsDesignerCheck[] = [];
  if (test.must_call.length === 0 && expectsTools) {
    checks.push({ label: '有呼叫工具', ok: called.size > 0 });
  }
  for (const name of test.must_call) {
    checks.push({ label: `呼叫 ${name}`, ok: calledTool(called, name) });
  }
  for (const file of test.must_cite) {
    checks.push({
      label: `檢索到「${file}」`,
      ok: run.sources.some((source) => source.includes(file)),
      detail: run.sources.length > 0 ? `實際來源：${run.sources.join('、')}` : '沒有檢索到任何來源',
    });
  }
  for (const phrase of test.must_contain) {
    const { found, detail } = checkPhrase(run.text, phrase);
    checks.push({ label: `答案包含「${phrase}」`, ok: found, ...(detail && { detail }) });
  }
  for (const phrase of test.must_not_contain) {
    const { found, detail } = checkPhrase(run.text, phrase);
    checks.push({ label: `答案不含「${phrase}」`, ok: !found, ...(detail && { detail }) });
  }
  return checks;
}

const failedRun = (
  run: DesignerRun,
  timedOut: boolean,
): TTarsDesignerCase['status'] | undefined => {
  if (timedOut) {
    return 'timeout';
  }
  return run.ok ? undefined : 'error';
};

async function runCase<Req>(
  test: TTarsScenarioTest,
  agentId: string,
  expectsTools: boolean,
  context: DesignerContext<Req>,
): Promise<TTarsDesignerCase & { runStatus?: number }> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), context.config.caseTimeoutMs);
  let run: DesignerRun;
  try {
    run = await context.deps.runAgent(context.req, {
      agentId,
      text: test.question,
      signal: controller.signal,
    });
  } catch (error) {
    run = {
      ok: false,
      text: '',
      toolCalls: [],
      sources: [],
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
  const failure = failedRun(run, controller.signal.aborted);
  const checks = failure ? [] : checkDesignerRun(test, run, expectsTools);
  return {
    question: test.question,
    status: failure ?? (checks.every((check) => check.ok) ? 'passed' : 'failed'),
    checks,
    tools: run.toolCalls.map((call) => call.name),
    sources: run.sources,
    answer: run.text.slice(0, ANSWER_CHARS),
    durationMs: Date.now() - startedAt,
    ...(run.error && { error: run.error }),
    runStatus: run.status,
  };
}

const environmentGap = (status: number, error: string | undefined): TTarsScenarioGap => ({
  kind: 'environment',
  summary: '測試執行被拒絕，與設計無關',
  evidence: `agent 執行回應 ${status}：${error ?? '沒有訊息'}`,
});

/**
 * Runs every test case of a spec against its agent, one at a time. A run refused for a reason
 * a retry cannot fix ends the verification: the remaining cases would fail the same way and
 * each still costs a model call.
 */
export async function verifyScenario<Req>(
  spec: TTarsScenarioSpec,
  agentId: string,
  context: DesignerContext<Req>,
): Promise<TTarsDesignerReport> {
  const expectsTools =
    spec.agent.switches.length > 0 ||
    spec.agent.tools.length > 0 ||
    spec.flows.some((flow) => flow.tool_name);
  const cases: TTarsDesignerCase[] = [];
  const gaps: TTarsScenarioGap[] = [...spec.gaps];
  for (const test of spec.tests.slice(0, context.config.maxTestCases)) {
    const { runStatus, ...result } = await runCase(test, agentId, expectsTools, context);
    cases.push(result);
    if (runStatus !== undefined && ENVIRONMENT_STATUSES.has(runStatus)) {
      gaps.push(environmentGap(runStatus, result.error));
      break;
    }
  }
  const outcome = {
    passed: cases.filter((entry) => entry.status === 'passed').length,
    total: spec.tests.length,
  };
  return {
    agentId,
    agentName: spec.agent.name,
    ...outcome,
    verdict: tarsScenarioVerdictOf(gaps, outcome),
    cases,
    gaps,
  };
}
