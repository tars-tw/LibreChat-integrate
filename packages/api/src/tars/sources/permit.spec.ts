jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

import type { TarsDownloadCheckInput } from './access';
import type { TarsSourceAgent } from './permit';
import { TARS_SOURCE_SCOPE_CHAT, TARS_SOURCE_SCOPE_GENERAL, tarsSourceRefKey } from './link';
import { createTarsSourcePermit } from './permit';

const agents: Record<string, TarsSourceAgent<string>> = {
  agent_on: { _id: 'on', tools: ['tars_knowledge_search'], tars_source_download: true },
  agent_off: { _id: 'off', tools: ['tars_knowledge_search'] },
  agent_reader: {
    _id: 'reader',
    tools: ['tars_plugin_read_knowledge_file'],
    tars_source_download: true,
  },
  agent_plain: { _id: 'plain', tools: ['web_search'], tars_source_download: true },
};

const viewer = { id: 'lc-1', tarsId: 'u1' };
const ref = (scope: string, documentId = 'd1') => ({ scope, knowledgeBaseId: 'kb1', documentId });

const setup = (allowed: (input: TarsDownloadCheckInput, documentId: string) => boolean) => {
  const checkDownloads = jest.fn(async (_tarsId: string, input: TarsDownloadCheckInput) =>
    input.documents.map((document) => ({
      knowledge_base_id: document.knowledgeBaseId,
      document_id: document.documentId,
      allowed: allowed(input, document.documentId),
      source: 'default',
    })),
  );
  const canViewAgent = jest.fn(async () => true);
  const findAgent = jest.fn(async (id: string) => agents[id] ?? null);
  const permit = createTarsSourcePermit({ findAgent, canViewAgent, checkDownloads });
  return { permit, checkDownloads, canViewAgent, findAgent };
};

describe('createTarsSourcePermit', () => {
  it('asks pwc_tars once per scope, with the rule each scope implies', async () => {
    const { permit, checkDownloads } = setup((input) => input.defaultAllowed || input.general);

    const allowed = await permit(viewer, [
      ref('agent_on'),
      ref('agent_on', 'd2'),
      ref('agent_off'),
      ref(TARS_SOURCE_SCOPE_GENERAL),
      ref(TARS_SOURCE_SCOPE_CHAT),
    ]);

    expect([...allowed].sort()).toEqual(
      [
        tarsSourceRefKey(ref('agent_on')),
        tarsSourceRefKey(ref('agent_on', 'd2')),
        tarsSourceRefKey(ref(TARS_SOURCE_SCOPE_GENERAL)),
      ].sort(),
    );
    const rules = Object.fromEntries(
      checkDownloads.mock.calls.map(([, input]) => [
        `${input.general}/${input.defaultAllowed}`,
        input.documents.length,
      ]),
    );
    expect(checkDownloads).toHaveBeenCalledTimes(4);
    expect(rules).toEqual({ 'false/true': 2, 'false/false': 1, 'true/false': 1 });
  });

  it('decides for an agent whose read-file tool named the file, not for one with neither tool', async () => {
    const { permit, checkDownloads } = setup((input) => input.defaultAllowed);
    const allowed = await permit(viewer, [ref('agent_reader'), ref('agent_plain')]);
    expect(allowed).toEqual(new Set([tarsSourceRefKey(ref('agent_reader'))]));
    expect(checkDownloads).toHaveBeenCalledTimes(1);
  });

  it('decides nothing for an agent that is gone or that the user may no longer use', async () => {
    const { permit, checkDownloads, canViewAgent } = setup(() => true);
    canViewAgent.mockResolvedValueOnce(false);

    expect(await permit(viewer, [ref('agent_on'), ref('agent_gone')])).toEqual(new Set());
    expect(checkDownloads).not.toHaveBeenCalled();
  });

  it('gives an unlinked user nothing without asking', async () => {
    const { permit, checkDownloads, findAgent } = setup(() => true);

    expect(await permit({ id: 'lc-2' }, [ref('agent_on')])).toEqual(new Set());
    expect(await permit(undefined, [ref('agent_on')])).toEqual(new Set());
    expect(findAgent).not.toHaveBeenCalled();
    expect(checkDownloads).not.toHaveBeenCalled();
  });

  it('fails closed when pwc_tars cannot answer', async () => {
    const { permit, checkDownloads } = setup(() => true);
    checkDownloads.mockRejectedValueOnce(new Error('down'));

    expect(await permit(viewer, [ref('agent_on'), ref(TARS_SOURCE_SCOPE_CHAT)])).toEqual(new Set());
  });
});
