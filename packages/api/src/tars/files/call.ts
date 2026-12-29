import { randomUUID } from 'crypto';
import type { TarsToolRunConfig } from '~/tars/tools/progress';
import type { TarsDataFile } from './sign';

/** Matches `route.ts` (`LOG_TOKEN`) and `langflow_tars` (`_CALL_ID`) so log correlation never drops to `-`. */
const CALL_ID_TOKEN = /^[\w.:-]{1,128}$/;

/** The tool call's id as the agent run hands it to the tool, else a fresh one for the logs. */
export function toolCallIdOf(runConfig: unknown): string {
  const id = (runConfig as TarsToolRunConfig | undefined)?.toolCall?.id;
  return typeof id === 'string' && CALL_ID_TOKEN.test(id) ? id : randomUUID();
}

/** `id:filename` on a single log line. */
export const describeTarsFile = ({ id, filename }: TarsDataFile): string =>
  `${id}:${typeof filename === 'string' ? filename.replace(/[\r\n]+/g, ' ') : ''}`;
