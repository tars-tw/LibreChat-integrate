import type { TPlugin } from 'librechat-data-provider';
import type { LocalizeFunction } from '~/common';
import { localizePlugins } from '../plugins';

const localize = ((key: string) => `t:${key}`) as LocalizeFunction;
const plugin = (pluginKey: string, name: string): TPlugin =>
  ({ pluginKey, name, description: 'English' }) as TPlugin;

describe('localizePlugins', () => {
  it('translates the name and description of a tool that ships with the app', () => {
    expect(localizePlugins([plugin('start_session', 'Start Session')], localize)[0]).toMatchObject({
      pluginKey: 'start_session',
      name: 't:com_ui_tool_start_session',
      description: 't:com_ui_tool_start_session_info',
    });
  });

  it('keeps a brand name and translates its description', () => {
    expect(
      localizePlugins([plugin('image_gen_oai', 'OpenAI Image Tools')], localize)[0],
    ).toMatchObject({
      name: 'OpenAI Image Tools',
      description: 't:com_ui_tool_image_gen_oai_info',
    });
  });

  it('leaves any other tool as the server sent it', () => {
    const other = plugin('toString', 'Custom');
    expect(localizePlugins([other], localize)[0]).toBe(other);
  });
});
