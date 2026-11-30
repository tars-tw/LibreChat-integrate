import { FolderUp, HardDrive, Lock, Network, Server } from 'lucide-react';
import {
  TARS_FILE_PROTOCOLS,
  TARS_PROTOCOL_DEFAULT_PORTS,
  isTarsFileProtocol,
  tarsProtocolNeedsCredentials,
  tarsProtocolUsesHostName,
} from 'librechat-data-provider';
import type { TTarsFileProtocol, TTarsFileSystemSource } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';

import { nameInvalid, portInvalid } from '../Sources/helpers';

export {
  NAME_MIN,
  NAME_MAX,
  nameInvalid,
  portInvalid,
  errorMessage,
  knowledgeBaseNames,
  knowledgeBasePickerOptions,
} from '../Sources/helpers';

/** Each protocol gets its own mark so the list reads at a glance. */
export const PROTOCOL_ICONS: Record<TTarsFileProtocol, LucideIcon> = {
  SMB: Network,
  FTP: FolderUp,
  SFTP: Lock,
  NFS: HardDrive,
};

export const protocolIcon = (protocol: string | null | undefined): LucideIcon =>
  PROTOCOL_ICONS[protocol as TTarsFileProtocol] ?? Server;

export const defaultPort = (protocol: TTarsFileProtocol): string =>
  String(TARS_PROTOCOL_DEFAULT_PORTS[protocol]);

export interface FileSystemForm {
  name: string;
  description: string;
  protocol: TTarsFileProtocol;
  host: string;
  port: string;
  path: string;
  hostName: string;
  /** Both start blank on edit — pwc_tars credentials never reach the browser. */
  account: string;
  password: string;
  enabled: boolean;
  allowedKmIds: string[];
}

export const emptyFileSystemForm: FileSystemForm = {
  name: '',
  description: '',
  protocol: TARS_FILE_PROTOCOLS[0],
  host: '',
  port: defaultPort(TARS_FILE_PROTOCOLS[0]),
  path: '',
  hostName: '',
  account: '',
  password: '',
  enabled: true,
  allowedKmIds: [],
};

/** pwc_tars upper-cases the protocol wherever it reads one, so rows saved in lower case (`sftp`) are the same protocol. */
const protocolOf = (mountType: string | null | undefined): TTarsFileProtocol => {
  const protocol = (mountType ?? '').toUpperCase();
  return isTarsFileProtocol(protocol) ? protocol : TARS_FILE_PROTOCOLS[0];
};

export const toFileSystemForm = (fileSystem: TTarsFileSystemSource): FileSystemForm => {
  const protocol = protocolOf(fileSystem.mount_type);
  return {
    ...emptyFileSystemForm,
    name: fileSystem.name,
    description: fileSystem.description ?? '',
    protocol,
    host: fileSystem.host ?? '',
    /** pwc_tars connects on the protocol's default when no port is stored, so that is the port in use. */
    port: fileSystem.port != null ? String(fileSystem.port) : defaultPort(protocol),
    path: fileSystem.path ?? '',
    hostName: fileSystem.host_name ?? '',
    enabled: fileSystem.status === 1,
    allowedKmIds: fileSystem.allowed_km_ids ?? [],
  };
};

/**
 * Names are held to today's length rule only when typed: a group named before
 * the rule (pwc_tars stores up to 255 characters) keeps saving under its name.
 */
export const nameRejected = (name: string, original?: string): boolean =>
  (original == null || name.trim() !== original.trim()) && nameInvalid(name);

/**
 * What a form needs before pwc_tars will accept it.
 *
 * The account and password are not part of this check on an existing group:
 * neither ever reaches the browser, so both start blank and a blank field
 * means "keep what is stored".
 */
export const connectionFieldsFilled = (form: FileSystemForm, isEdit: boolean): boolean => {
  if (form.host.trim() === '') {
    return false;
  }
  if (isEdit || !tarsProtocolNeedsCredentials(form.protocol)) {
    return true;
  }
  return form.account.trim() !== '' && form.password !== '';
};

export const needsCredentials = (protocol: TTarsFileProtocol): boolean =>
  tarsProtocolNeedsCredentials(protocol);

export const usesHostName = (protocol: TTarsFileProtocol): boolean =>
  tarsProtocolUsesHostName(protocol);

/** Matches the original page: case-insensitive, across the fields on screen. */
export const filterFileSystems = (
  fileSystems: TTarsFileSystemSource[],
  search: string,
  protocol: string,
): TTarsFileSystemSource[] => {
  const query = search.trim().toLowerCase();
  return fileSystems.filter((fileSystem) => {
    if (protocol !== '' && fileSystem.mount_type !== protocol) {
      return false;
    }
    if (query === '') {
      return true;
    }
    return [fileSystem.name, fileSystem.host, fileSystem.path].some(
      (field) => field != null && field.toLowerCase().includes(query),
    );
  });
};

export interface FileRow {
  name: string;
  directory: string;
}

/**
 * The path a connection test walks: the folder on the form, or `/` before one
 * is picked. SMB paths may be typed with Windows backslashes.
 */
export const fileServerTestPath = (protocol: TTarsFileProtocol, path: string): string => {
  const value = path.trim() || '/';
  return protocol === 'SMB' ? value.replace(/\\/g, '/') : value;
};

const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean);

/**
 * A group's path as the list and its details show it: forward slashes, one
 * leading `/`, no trailing one, and `/` for the server's whole root. SMB stores
 * its share without a leading slash (`SharedFolder`), the others with one.
 */
export const groupPathLabel = (path: string | null | undefined): string =>
  `/${segmentsOf((path ?? '').replace(/\\/g, '/')).join('/')}`;

/** An SMB path's first segment is the share; without one every later sync fails. */
export const hasSmbShare = (path: string): boolean =>
  segmentsOf(fileServerTestPath('SMB', path)).length > 0;

/**
 * What pwc_tars refuses to save, or saves but cannot sync: an SMB path with no
 * share, or an NFS group with no export picked.
 */
export const missingFolder = (form: Pick<FileSystemForm, 'protocol' | 'path'>): boolean =>
  (form.protocol === 'SMB' && !hasSmbShare(form.path)) ||
  (form.protocol === 'NFS' && form.path.trim() === '');

/** Why the form cannot be saved yet. */
export type SaveBlocker =
  | 'unchanged'
  | 'name'
  | 'host'
  | 'credentials'
  | 'port'
  | 'smb_share'
  | 'nfs_export';

const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * Whether the form differs from the group as stored. A typed account or
 * password counts, since blank means "keep the stored one"; the path counts
 * by where it points, however it is spelt.
 */
export const formChanged = (form: FileSystemForm, original: FileSystemForm): boolean =>
  form.name.trim() !== original.name.trim() ||
  form.description !== original.description ||
  form.protocol !== original.protocol ||
  form.host.trim() !== original.host.trim() ||
  form.port.trim() !== original.port.trim() ||
  groupPathLabel(form.path) !== groupPathLabel(original.path) ||
  form.hostName.trim() !== original.hostName.trim() ||
  form.account.trim() !== original.account.trim() ||
  form.password !== original.password ||
  form.enabled !== original.enabled ||
  !sameIds(form.allowedKmIds, original.allowedKmIds);

/**
 * Everything standing between the form and a save, in the order the form
 * reads; empty when it can be saved. `original` is the stored group on an
 * edit and `null` for a new one. An unchanged edit reports only that, since
 * nothing else would change what is stored.
 */
export const saveBlockers = (
  form: FileSystemForm,
  original: FileSystemForm | null,
): SaveBlocker[] => {
  if (original != null && !formChanged(form, original)) {
    return ['unchanged'];
  }
  const blockers: SaveBlocker[] = [];
  if (nameRejected(form.name, original?.name)) {
    blockers.push('name');
  }
  if (form.host.trim() === '') {
    blockers.push('host');
  }
  if (!connectionFieldsFilled(form, original != null) && form.host.trim() !== '') {
    blockers.push('credentials');
  }
  if (portInvalid(form.port)) {
    blockers.push('port');
  }
  if (missingFolder(form)) {
    blockers.push(form.protocol === 'NFS' ? 'nfs_export' : 'smb_share');
  }
  return blockers;
};

/**
 * An NFS server only mounts what it exports, so until one is picked the test
 * asks for the export list instead of walking `/`.
 */
export const listsNfsExports = (form: Pick<FileSystemForm, 'protocol' | 'path'>): boolean =>
  form.protocol === 'NFS' && form.path.trim() === '';

/** SMB tested at `/` answers with the server's share names rather than files. */
export const listsSmbShares = (protocol: TTarsFileProtocol, testedPath: string): boolean =>
  protocol === 'SMB' && segmentsOf(fileServerTestPath(protocol, testedPath)).length === 0;

const toRow = (relative: string): FileRow => {
  const cut = relative.lastIndexOf('/');
  return {
    name: cut === -1 ? relative : relative.slice(cut + 1),
    directory: cut === -1 ? '' : relative.slice(0, cut),
  };
};

/** Every folder along the way to each directory, one path segment at a time. */
const foldersAlong = (directories: string[]): string[] => {
  const folders = new Set<string>();
  directories.forEach((directory) => {
    let acc = '';
    segmentsOf(directory).forEach((segment) => {
      acc = acc === '' ? segment : `${acc}/${segment}`;
      folders.add(acc);
    });
  });
  return Array.from(folders).sort((a, b) => a.localeCompare(b));
};

/**
 * Every folder along the way to any of `files` — what lets a folder be picked
 * from a list instead of typed by hand.
 */
export const discoverFolders = (files: string[]): string[] =>
  foldersAlong(
    files
      .filter((file) => !file.endsWith('/'))
      .map((file) => toRow(file.replace(/\\/g, '/')).directory),
  );

/** Every folder from the root down to `location`: `/a/b` → `/`, `/a`, `/a/b`. */
export const breadcrumbOf = (location: string): { name: string; path: string }[] => {
  const segments = segmentsOf(location);
  return [
    { name: '/', path: '/' },
    ...segments.map((name, index) => ({
      name,
      path: `/${segments.slice(0, index + 1).join('/')}`,
    })),
  ];
};

/** Why a browsed folder cannot become the group path; `null` when it can. */
export type GroupPathBlocker = 'smb_share' | 'nfs_export';

/**
 * SMB reaches files through a share, so the group path must start with one;
 * NFS mounts only what the server exports, so `/` and an export list are not
 * places a group can live.
 */
export const groupPathBlocker = (
  protocol: TTarsFileProtocol,
  location: string,
  listedExports: boolean,
): GroupPathBlocker | null => {
  if (protocol === 'SMB' && !hasSmbShare(location)) {
    return 'smb_share';
  }
  if (protocol === 'NFS' && (listedExports || segmentsOf(location).length === 0)) {
    return 'nfs_export';
  }
  return null;
};
