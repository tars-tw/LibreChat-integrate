import { tarsScenarioVerdictOf, tarsScenarioDesignerConfigSchema } from '../src/designer';

describe('scenario designer verdict', () => {
  const gap = (kind: 'data' | 'feature' | 'unknown' | 'manual_setup') => ({ kind });

  it('is ready only when every test case passed and nothing is missing', () => {
    expect(tarsScenarioVerdictOf([], { passed: 3, total: 3 })).toBe('ready');
    expect(tarsScenarioVerdictOf([], { passed: 2, total: 3 })).toBe('failed');
    expect(tarsScenarioVerdictOf([], { passed: 0, total: 0 })).toBe('failed');
    expect(tarsScenarioVerdictOf([])).toBe('unverified');
  });

  it('puts an established missing feature ahead of an open question, and both ahead of a prerequisite', () => {
    const passed = { passed: 3, total: 3 };
    expect(tarsScenarioVerdictOf([gap('data'), gap('unknown'), gap('feature')], passed)).toBe(
      'missing_feature',
    );
    expect(tarsScenarioVerdictOf([gap('manual_setup'), gap('unknown')], passed)).toBe(
      'needs_review',
    );
    expect(tarsScenarioVerdictOf([gap('manual_setup')], passed)).toBe('missing_prerequisite');
  });

  it('refuses a deployment note whose id a gap could not cite', () => {
    const parsed = tarsScenarioDesignerConfigSchema.safeParse({
      notes: [{ id: 'Has Spaces', kind: 'manual', statement: 'x' }],
    });
    expect(parsed.success).toBe(false);
  });
});
