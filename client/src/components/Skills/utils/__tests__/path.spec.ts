import type { TSkillFile } from 'librechat-data-provider';
import { joinPath, nameProblem, folderChoices, folderProblem, parentFolders } from '../path';

const files = [
  { relativePath: 'references/api/guide.md' },
  { relativePath: 'LICENSE.txt' },
] as TSkillFile[];

describe('skill file paths', () => {
  it('joins a folder and a name, without the slashes typed around the folder', () => {
    expect(joinPath('', 'a.md')).toBe('a.md');
    expect(joinPath(' /references/api/ ', 'a.md')).toBe('references/api/a.md');
  });

  it('names every folder a path sits in', () => {
    expect(parentFolders('a/b/c.md')).toEqual(['a', 'a/b']);
    expect(parentFolders('c.md')).toEqual([]);
  });

  it('offers the folders in use, then the usual ones', () => {
    expect(folderChoices(files)).toEqual(['references', 'references/api', 'scripts', 'assets']);
  });

  it.each([
    ['', null],
    ['references/api', null],
    ['a//b', 'com_ui_skill_path_segments'],
    ['../up', 'com_ui_skill_path_segments'],
    ['資料', 'com_ui_skill_path_chars'],
    ['skill.md', 'com_ui_skill_path_reserved'],
  ])('checks the folder %p', (folder, problem) => {
    expect(folderProblem(folder)).toBe(problem);
  });

  it.each([
    ['', 'a.md', null],
    ['', 'LICENSE.txt', null],
    ['', '', 'com_ui_skill_path_empty'],
    ['', 'a b.md', 'com_ui_skill_path_chars'],
    ['', 'a/b.md', 'com_ui_skill_path_chars'],
    ['', '..', 'com_ui_skill_path_chars'],
    ['', 'skill.md', 'com_ui_skill_path_reserved'],
    ['', 'a'.repeat(501), 'com_ui_skill_path_long'],
    ['', 'references', 'com_ui_skill_path_clash'],
    ['LICENSE.txt', 'a.md', 'com_ui_skill_path_clash'],
  ])('checks a file in %p named %p', (folder, name, problem) => {
    expect(nameProblem(folder, name, files)).toBe(problem);
  });
});
