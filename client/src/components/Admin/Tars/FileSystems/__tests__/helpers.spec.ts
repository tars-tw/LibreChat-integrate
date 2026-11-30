import {
  hasSmbShare,
  breadcrumbOf,
  missingFolder,
  groupPathLabel,
  listsSmbShares,
  listsNfsExports,
  discoverFolders,
  groupPathBlocker,
  fileServerTestPath,
} from '../helpers';

describe('fileServerTestPath', () => {
  it('tests `/` until a folder is picked and normalises SMB backslashes', () => {
    expect(fileServerTestPath('FTP', '  ')).toBe('/');
    expect(fileServerTestPath('SMB', '\\SharedFolder\\sub')).toBe('/SharedFolder/sub');
    expect(fileServerTestPath('FTP', 'a\\b')).toBe('a\\b');
  });
});

describe('groupPathLabel', () => {
  it("shows every protocol's stored path the same way", () => {
    expect(groupPathLabel('SharedFolder')).toBe('/SharedFolder');
    expect(groupPathLabel('\\SharedFolder\\SMB測試\\')).toBe('/SharedFolder/SMB測試');
    expect(groupPathLabel('/mnt/data/nfs_data/')).toBe('/mnt/data/nfs_data');
    expect(groupPathLabel('/')).toBe('/');
    expect(groupPathLabel('')).toBe('/');
    expect(groupPathLabel(null)).toBe('/');
  });
});

describe('missingFolder', () => {
  it('requires an SMB share, as pwc_tars refuses to save without one', () => {
    expect(missingFolder({ protocol: 'SMB', path: '' })).toBe(true);
    expect(missingFolder({ protocol: 'SMB', path: '/' })).toBe(true);
    expect(missingFolder({ protocol: 'SMB', path: '/SharedFolder' })).toBe(false);
    expect(hasSmbShare('SharedFolder')).toBe(true);
  });

  it('requires an NFS export but lets FTP and SFTP save the root', () => {
    expect(missingFolder({ protocol: 'NFS', path: '' })).toBe(true);
    expect(missingFolder({ protocol: 'NFS', path: '/' })).toBe(false);
    expect(missingFolder({ protocol: 'FTP', path: '' })).toBe(false);
    expect(missingFolder({ protocol: 'SFTP', path: '' })).toBe(false);
  });
});

describe('listsNfsExports', () => {
  it('asks for the export list only while no NFS export is picked', () => {
    expect(listsNfsExports({ protocol: 'NFS', path: '' })).toBe(true);
    expect(listsNfsExports({ protocol: 'NFS', path: '/mnt/data' })).toBe(false);
    expect(listsNfsExports({ protocol: 'SMB', path: '' })).toBe(false);
  });
});

describe('listsSmbShares', () => {
  it('treats an SMB test at `/` as the share list, and anything below as a folder', () => {
    expect(listsSmbShares('SMB', '/')).toBe(true);
    expect(listsSmbShares('SMB', '')).toBe(true);
    expect(listsSmbShares('SMB', 'SharedFolder')).toBe(false);
    expect(listsSmbShares('FTP', '/')).toBe(false);
  });
});

describe('breadcrumbOf', () => {
  it('walks from the root down to the folder on screen', () => {
    expect(breadcrumbOf('/SharedFolder/SMB測試/')).toEqual([
      { name: '/', path: '/' },
      { name: 'SharedFolder', path: '/SharedFolder' },
      { name: 'SMB測試', path: '/SharedFolder/SMB測試' },
    ]);
    expect(breadcrumbOf('/')).toEqual([{ name: '/', path: '/' }]);
  });
});

describe('groupPathBlocker', () => {
  it('needs a share on SMB and an export on NFS; anywhere is fine for FTP and SFTP', () => {
    expect(groupPathBlocker('SMB', '/', false)).toBe('smb_share');
    expect(groupPathBlocker('SMB', '/SharedFolder', false)).toBeNull();
    expect(groupPathBlocker('NFS', '/', false)).toBe('nfs_export');
    expect(groupPathBlocker('NFS', '/mnt/data', true)).toBe('nfs_export');
    expect(groupPathBlocker('NFS', '/mnt/data/nfs_data', false)).toBeNull();
    expect(groupPathBlocker('FTP', '/', false)).toBeNull();
    expect(groupPathBlocker('SFTP', '/', false)).toBeNull();
  });
});

describe('discoverFolders', () => {
  it('lists every folder along the way, for the knowledge-base import dialog', () => {
    expect(discoverFolders(['a/b/c.txt', '/d/e.txt', 'x\\y.txt', 'skip/'])).toEqual([
      'a',
      'a/b',
      'd',
      'x',
    ]);
  });
});
