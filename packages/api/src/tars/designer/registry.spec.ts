import type { TarsDesignerRuntime } from './registry';
import { configureTarsDesigner, getTarsDesignerRuntime } from './registry';

describe('情境設計師 runtime registry', () => {
  afterEach(() => configureTarsDesigner(undefined));

  it('has no runtime until the app registers one', () => {
    expect(getTarsDesignerRuntime()).toBeUndefined();
  });

  it('builds the runtime only when a tool asks for it', () => {
    const runtime = { mintId: () => 'id' } as TarsDesignerRuntime;
    const build = jest.fn(() => runtime);

    configureTarsDesigner(build);

    expect(build).not.toHaveBeenCalled();
    expect(getTarsDesignerRuntime()).toBe(runtime);
    expect(build).toHaveBeenCalledTimes(1);
  });
});
