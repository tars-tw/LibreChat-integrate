import { TARS_TOOL_MEMORY_BOUNDS, tarsConfigSchema } from '../src/tars';

describe('tarsConfigSchema.toolMemory', () => {
  it('applies documented defaults when omitted', () => {
    const parsed = tarsConfigSchema.parse({});
    expect(parsed.toolMemory).toEqual({
      enabled: false,
      shadowMode: false,
      recommendTimeoutMs: 1200,
      toolCountThreshold: 20,
      maxInitialTools: 12,
      maxInitialSchemaTokens: 4500,
      loadAllAfterSearches: 2,
    });
  });

  it('accepts boundary values matching TARS_TOOL_MEMORY_BOUNDS', () => {
    const minParsed = tarsConfigSchema.parse({
      toolMemory: {
        enabled: true,
        shadowMode: true,
        toolCountThreshold: TARS_TOOL_MEMORY_BOUNDS.toolCountThreshold.min,
        maxInitialTools: TARS_TOOL_MEMORY_BOUNDS.maxInitialTools.min,
        maxInitialSchemaTokens: TARS_TOOL_MEMORY_BOUNDS.maxInitialSchemaTokens.min,
        recommendTimeoutMs: TARS_TOOL_MEMORY_BOUNDS.recommendTimeoutMs.min,
        loadAllAfterSearches: TARS_TOOL_MEMORY_BOUNDS.loadAllAfterSearches.min,
      },
    });
    expect(minParsed.toolMemory.enabled).toBe(true);
    expect(minParsed.toolMemory.toolCountThreshold).toBe(5);

    const maxParsed = tarsConfigSchema.parse({
      toolMemory: {
        toolCountThreshold: TARS_TOOL_MEMORY_BOUNDS.toolCountThreshold.max,
        maxInitialTools: TARS_TOOL_MEMORY_BOUNDS.maxInitialTools.max,
        maxInitialSchemaTokens: TARS_TOOL_MEMORY_BOUNDS.maxInitialSchemaTokens.max,
        recommendTimeoutMs: TARS_TOOL_MEMORY_BOUNDS.recommendTimeoutMs.max,
        loadAllAfterSearches: TARS_TOOL_MEMORY_BOUNDS.loadAllAfterSearches.max,
      },
    });
    expect(maxParsed.toolMemory.maxInitialSchemaTokens).toBe(20000);
  });

  it('rejects out-of-range and non-integer values', () => {
    expect(tarsConfigSchema.safeParse({ toolMemory: { toolCountThreshold: 4 } }).success).toBe(
      false,
    );
    expect(tarsConfigSchema.safeParse({ toolMemory: { toolCountThreshold: 101 } }).success).toBe(
      false,
    );
    expect(tarsConfigSchema.safeParse({ toolMemory: { maxInitialTools: 2 } }).success).toBe(false);
    expect(
      tarsConfigSchema.safeParse({ toolMemory: { maxInitialSchemaTokens: 500 } }).success,
    ).toBe(false);
    expect(tarsConfigSchema.safeParse({ toolMemory: { recommendTimeoutMs: 100 } }).success).toBe(
      false,
    );
    expect(tarsConfigSchema.safeParse({ toolMemory: { loadAllAfterSearches: 6 } }).success).toBe(
      false,
    );
    expect(tarsConfigSchema.safeParse({ toolMemory: { toolCountThreshold: 10.5 } }).success).toBe(
      false,
    );
  });
});
