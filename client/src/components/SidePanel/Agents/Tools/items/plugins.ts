import type { TPlugin } from 'librechat-data-provider';
import type { LocalizeFunction } from '~/common';
import type { TranslationKeys } from '~/hooks';

/** Card text for tools that ship with the app. The server's manifest carries it in English
 *  only; brand names have no entry and stay as the manifest writes them. */
const PLUGIN_TEXT: Record<string, { name?: TranslationKeys; description: TranslationKeys }> = {
  image_gen_oai: { description: 'com_ui_tool_image_gen_oai_info' },
  gemini_image_gen: { description: 'com_ui_tool_gemini_image_gen_info' },
  start_session: {
    name: 'com_ui_tool_start_session',
    description: 'com_ui_tool_start_session_info',
  },
  send_message: { name: 'com_ui_tool_send_message', description: 'com_ui_tool_send_message_info' },
};

export function localizePlugins(plugins: TPlugin[], localize: LocalizeFunction): TPlugin[] {
  return plugins.map((plugin) => {
    if (!Object.hasOwn(PLUGIN_TEXT, plugin.pluginKey)) {
      return plugin;
    }
    const text = PLUGIN_TEXT[plugin.pluginKey];
    return {
      ...plugin,
      name: text.name ? localize(text.name) : plugin.name,
      description: localize(text.description),
    };
  });
}
