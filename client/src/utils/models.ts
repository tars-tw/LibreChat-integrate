/** Reads digits as numbers, so `gpt-6.1` sorts past `gpt-6` and `gpt-10` past `gpt-9`. */
const modelCollator = new Intl.Collator('zh-Hant-TW', { numeric: true });

/**
 * The model pickers' order, newest version first: `gpt-6.1-sol`, `gpt-6-sol`, `gpt-5.6-sol`,
 * `gpt-4.1-mini`. A provider lists its models in an order of its own (OpenAI's catalog has
 * none), and the first one listed is what the pickers fall back to.
 */
export const compareModelNames = (a: string, b: string): number => modelCollator.compare(b, a);
