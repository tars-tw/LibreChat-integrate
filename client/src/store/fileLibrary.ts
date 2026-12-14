import { createStorageAtom } from './jotai-utils';

/** Whether file lists show what a run worked with (scripts, data dumps, logs); off by default. */
export const showIntermediateFilesAtom = createStorageAtom<boolean>('showIntermediateFiles', false);
