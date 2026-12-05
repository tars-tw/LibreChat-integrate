jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type { TarsSourceScope } from './scope';
import {
  canSeeTarsSource,
  splitTarsSourceGrants,
  mergeTarsSourceGrants,
  resolveTarsSourceScope,
  assertTarsSourceDeletable,
  TARS_SOURCE_GRANT_REFUSED,
  TARS_SOURCE_DELETE_REFUSED,
} from './scope';
import { invalidateTarsManagedKnowledgeBasesCache } from '~/tars/managed';
import { TarsRequestError } from '~/tars/client';

const manager: TarsSourceScope = {
  all: false,
  tarsId: 'u-mgr',
  knowledgeBaseIds: new Set(['kb-a']),
};
const admin: TarsSourceScope = { all: true, tarsId: 'u-adm', knowledgeBaseIds: new Set() };

const refusal = (fn: () => unknown): TarsRequestError | null => {
  try {
    fn();
    return null;
  } catch (error) {
    return error as TarsRequestError;
  }
};

describe('splitTarsSourceGrants', () => {
  it('keeps the managed grants visible and withholds the rest', () => {
    expect(splitTarsSourceGrants(manager, ['kb-a', 'kb-b'])).toEqual({
      visible: ['kb-a'],
      hidden: ['kb-b'],
    });
  });

  it('shows an admin every grant', () => {
    expect(splitTarsSourceGrants(admin, ['kb-a', 'kb-b'])).toEqual({
      visible: ['kb-a', 'kb-b'],
      hidden: [],
    });
  });
});

describe('canSeeTarsSource', () => {
  it.each([
    ['a row granted to a managed knowledge base', 'u-other', ['kb-b', 'kb-a'], true],
    ['a row the viewer created, granted nowhere', 'u-mgr', [], true],
    ['a row the viewer created, granted elsewhere', 'u-mgr', ['kb-b'], true],
    ['someone else’s row granted elsewhere', 'u-other', ['kb-b'], false],
    ['someone else’s row granted nowhere', 'u-other', [], false],
    ['a row with no author granted nowhere', null, [], false],
  ])('%s → %s', (_label, createdBy, grants, expected) => {
    expect(canSeeTarsSource(manager, createdBy, grants)).toBe(expected);
  });

  it('shows an admin everything', () => {
    expect(canSeeTarsSource(admin, 'u-other', ['kb-b'])).toBe(true);
  });
});

describe('mergeTarsSourceGrants', () => {
  it('keeps the grants the viewer cannot see, whatever they ask for', () => {
    expect(mergeTarsSourceGrants(manager, ['kb-a', 'kb-b'], [])).toEqual(['kb-b']);
    expect(mergeTarsSourceGrants(manager, ['kb-b'], ['kb-a'])).toEqual(['kb-a', 'kb-b']);
  });

  it('accepts a hidden grant sent back unchanged without duplicating it', () => {
    expect(mergeTarsSourceGrants(manager, ['kb-b'], ['kb-b', 'kb-a'])).toEqual(['kb-b', 'kb-a']);
  });

  it('refuses a new grant outside the scope with 403', () => {
    const error = refusal(() => mergeTarsSourceGrants(manager, ['kb-a'], ['kb-a', 'kb-c']));
    expect(error).toBeInstanceOf(TarsRequestError);
    expect(error?.status).toBe(403);
    expect(error?.serverMessage).toBe(TARS_SOURCE_GRANT_REFUSED);
  });

  it('saves exactly what an admin asked for', () => {
    expect(mergeTarsSourceGrants(admin, ['kb-a', 'kb-b'], ['kb-c'])).toEqual(['kb-c']);
  });
});

describe('assertTarsSourceDeletable', () => {
  it('allows a row whose grants are all managed, or that has none', () => {
    expect(refusal(() => assertTarsSourceDeletable(manager, ['kb-a']))).toBeNull();
    expect(refusal(() => assertTarsSourceDeletable(manager, []))).toBeNull();
  });

  it('refuses a row also granted to a knowledge base the viewer does not manage', () => {
    const error = refusal(() => assertTarsSourceDeletable(manager, ['kb-a', 'kb-b']));
    expect(error?.status).toBe(403);
    expect(error?.serverMessage).toBe(TARS_SOURCE_DELETE_REFUSED);
  });

  it('lets an admin delete anything', () => {
    expect(refusal(() => assertTarsSourceDeletable(admin, ['kb-b']))).toBeNull();
  });
});

describe('resolveTarsSourceScope', () => {
  const buildResponse = (body: unknown): Response =>
    ({ status: 200, ok: true, json: async () => body }) as Response;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    invalidateTarsManagedKnowledgeBasesCache();
  });

  afterEach(() => jest.restoreAllMocks());

  it('makes an admin through a group an admin without asking pwc_tars', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    const scope = await resolveTarsSourceScope({
      tarsId: 'u-adm',
      tarsRoleId: 106,
      tarsRoleIds: [106, 1],
    });
    expect(scope.all).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('scopes anyone else to the knowledge bases they manage', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        buildResponse({ success: true, data: { all: false, knowledge_base_ids: ['kb-a'] } }),
      );
    const scope = await resolveTarsSourceScope({ tarsId: 'u-mgr', tarsRoleIds: [106] });
    expect(scope).toEqual({ all: false, tarsId: 'u-mgr', knowledgeBaseIds: new Set(['kb-a']) });
  });

  it('refuses an unlinked account with 403', async () => {
    await expect(resolveTarsSourceScope({ tarsId: null })).rejects.toMatchObject({ status: 403 });
  });
});
