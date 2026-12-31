import type { TSkillFile } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

/** The rules the server holds a skill file's path to, checked here so a name can be fixed
 *  before anything is sent. */
const NAME_CHARS = /^[a-zA-Z0-9._-]+$/;
const MAX_PATH_LENGTH = 500;
const INSTRUCTIONS = 'SKILL.MD';

/** The folders skills are laid out in by convention. */
const USUAL_FOLDERS = ['references', 'scripts', 'assets'];

/** The folder as it is stored: without the slashes a person may type around it. */
export const cleanFolder = (folder: string): string => folder.trim().replace(/^\/+|\/+$/g, '');

export const joinPath = (folder: string, name: string): string => {
  const parent = cleanFolder(folder);
  return parent === '' ? name : `${parent}/${name}`;
};

/** Every folder a path sits in, outermost first. */
export function parentFolders(path: string): string[] {
  const segments = path.split('/').slice(0, -1);
  return segments.map((_segment, index) => segments.slice(0, index + 1).join('/'));
}

/** The folders to offer: those the skill already has, then the usual ones it lacks. */
export function folderChoices(files: TSkillFile[]): string[] {
  const used = new Set(files.flatMap((file) => parentFolders(file.relativePath)));
  return [...Array.from(used).sort(), ...USUAL_FOLDERS.filter((folder) => !used.has(folder))];
}

/** What is wrong with a folder, as a message to show, or null when files can go in it. */
export function folderProblem(folder: string): TranslationKeys | null {
  const path = cleanFolder(folder);
  if (path === '') {
    return null;
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return 'com_ui_skill_path_segments';
  }
  if (!segments.every((segment) => NAME_CHARS.test(segment))) {
    return 'com_ui_skill_path_chars';
  }
  return segments[0].toUpperCase() === INSTRUCTIONS ? 'com_ui_skill_path_reserved' : null;
}

/** What is wrong with a file's name in a folder, as a message to show, or null when it can be
 *  stored. A file that is already there is not a problem: it can be replaced. */
export function nameProblem(
  folder: string,
  name: string,
  files: TSkillFile[],
): TranslationKeys | null {
  if (name === '') {
    return 'com_ui_skill_path_empty';
  }
  if (!NAME_CHARS.test(name) || name === '.' || name === '..') {
    return 'com_ui_skill_path_chars';
  }
  const path = joinPath(folder, name);
  if (path.toUpperCase() === INSTRUCTIONS) {
    return 'com_ui_skill_path_reserved';
  }
  if (path.length > MAX_PATH_LENGTH) {
    return 'com_ui_skill_path_long';
  }
  /* A name cannot be a file and a folder at once. */
  const clashes = files.some(
    ({ relativePath }) =>
      relativePath.startsWith(`${path}/`) || path.startsWith(`${relativePath}/`),
  );
  return clashes ? 'com_ui_skill_path_clash' : null;
}
