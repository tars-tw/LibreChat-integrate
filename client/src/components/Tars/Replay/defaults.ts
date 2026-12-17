import { Constants, LocalStorageKeys } from 'librechat-data-provider';

/** What a new chat remembers its switches under, across tabs. */
const SWITCH_PREFIXES: readonly string[] = [
  LocalStorageKeys.LAST_MCP_,
  LocalStorageKeys.LAST_MCP_TOOLS_,
  LocalStorageKeys.LAST_CODE_TOGGLE_,
  LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_,
  LocalStorageKeys.LAST_WEB_SEARCH_COUNTRY_,
  LocalStorageKeys.LAST_SQL_AGENT_TOGGLE_,
  LocalStorageKeys.LAST_RAG_AGENT_TOGGLE_,
  LocalStorageKeys.LAST_CHART_AGENT_TOGGLE_,
  LocalStorageKeys.LAST_FILE_AGENT_TOGGLE_,
  LocalStorageKeys.LAST_TARS_PLUGINS_,
  LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_,
  LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_,
  LocalStorageKeys.LAST_SKILLS_TOGGLE_,
  LocalStorageKeys.LAST_MEMORY_TOGGLE_,
];

const NEW_CHAT_SUFFIX = new RegExp(
  `_(${Constants.NEW_CONVO}|${Constants.spec_defaults_key})(_TIMESTAMP)?$`,
);

/** The attachments an unsent new chat holds, which would otherwise wait in the reader's next one. */
const FILES_KEY = `${LocalStorageKeys.FILES_DRAFT}${Constants.NEW_CONVO}`;

const heldKeys = (): string[] =>
  Object.keys(localStorage).filter(
    (key) =>
      key === FILES_KEY ||
      (NEW_CHAT_SUFFIX.test(key) && SWITCH_PREFIXES.some((prefix) => key.startsWith(prefix))),
  );

/**
 * Holds the reader's own new-chat switches and attachments and returns what puts them back: a chat
 * stores both for the next one, so a replay would otherwise leave someone else's there. With the
 * browser's storage blocked there is nothing to hold, and the replay goes on.
 */
export function holdSwitchDefaults(): () => void {
  let held: Map<string, string>;
  try {
    held = new Map(
      heldKeys().flatMap((key) => {
        const value = localStorage.getItem(key);
        return value == null ? [] : [[key, value]];
      }),
    );
  } catch (error) {
    console.error('[holdSwitchDefaults] Could not read the new-chat defaults', error);
    return () => undefined;
  }
  return () => {
    try {
      /** Removed first, which also makes room for what is put back. */
      heldKeys()
        .filter((key) => !held.has(key))
        .forEach((key) => localStorage.removeItem(key));
      held.forEach((value, key) => localStorage.setItem(key, value));
    } catch (error) {
      console.error('[holdSwitchDefaults] Could not put the new-chat defaults back', error);
    }
  };
}
