import mongoose from 'mongoose';
import { SkillsScope } from 'librechat-data-provider';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createModels, createMethods } from '@librechat/data-schemas';
import type { TarsAgentReader, TarsAgentHistory } from './snapshot';
import {
  toTarsTraceAgent,
  tarsLinkedAgentIds,
  tarsPickedSkillIds,
  tarsAgentSettingsAt,
  tarsAgentFingerprint,
  readTarsAgentFingerprint,
  TARS_AGENT_HISTORY_FIELDS,
} from './snapshot';

const agent: TarsAgentHistory = {
  id: 'agent_a',
  model: 'now',
  updatedAt: '2026-12-10T00:00:00Z',
  versions: [
    { model: 'first', updatedAt: '2026-12-01T00:00:00Z' },
    { model: 'second', updatedAt: '2026-12-05T00:00:00Z' },
  ],
};
const NO_NAMES = { agents: new Map(), skills: new Map(), knowledgeBases: new Map() };

describe('tarsAgentSettingsAt', () => {
  it('takes the last version saved by the time the turn ran', () => {
    expect(tarsAgentSettingsAt(agent, '2026-12-04T00:00:00Z').settings.model).toBe('first');
    expect(tarsAgentSettingsAt(agent, '2026-12-05T00:00:00Z').settings.model).toBe('second');
  });

  it.each([
    ['no start time', agent, null],
    ['an unreadable start time', agent, 'soon'],
    ['no versions', { ...agent, versions: null }, '2026-12-04T00:00:00Z'],
    ['an agent without dates', { id: 'agent_a', versions: [{}] }, '2026-12-04T00:00:00Z'],
  ])('stands in with the current settings, and says so, for %s', (_name, history, ranAt) => {
    expect(tarsAgentSettingsAt(history, ranAt)).toEqual({
      settings: history,
      atRun: false,
      changedSince: false,
      version: null,
    });
  });
});

describe('tarsAgentFingerprint', () => {
  it('ignores key order, unset fields and when the settings were saved, and nothing else', () => {
    const picks = { rag_agent: ['a'], sql_agent: [] };
    const base = tarsAgentFingerprint({ model: 'm', tools: ['x'], tars_knowledge_bases: picks });
    const same = {
      updatedAt: new Date(),
      tars_knowledge_bases: { rag_agent: ['a'] },
      tools: ['x'],
      model: 'm',
      description: '',
      edges: [],
      skills: null,
    };
    expect(tarsAgentFingerprint(same)).toBe(base);
    expect(tarsAgentFingerprint({ ...same, instructions: 'Be brief' })).not.toBe(base);
    expect(tarsAgentFingerprint({ ...same, tools: ['x', 'y'] })).not.toBe(base);
  });

  const read = (getAgent?: TarsAgentReader, startedAt: number | undefined = Date.parse(RAN)) =>
    readTarsAgentFingerprint('agent_a', startedAt, getAgent);
  const RAN = '2026-12-05T00:00:00Z';

  it('is not recorded when what ran is not certain', async () => {
    const saved = { model: 'm', updatedAt: '2026-12-04T00:00:00Z' };
    await expect(read(async () => saved)).resolves.toBe(tarsAgentFingerprint(saved));
    await expect(
      read(async () => ({ ...saved, updatedAt: '2026-12-06' })),
    ).resolves.toBeUndefined();
    await expect(read(async () => null)).resolves.toBeUndefined();
    await expect(read(undefined)).resolves.toBeUndefined();
    await expect(readTarsAgentFingerprint(null, 1, async () => saved)).resolves.toBeUndefined();
    await expect(
      readTarsAgentFingerprint('agent_a', undefined, async () => saved),
    ).resolves.toBeUndefined();
    await expect(read(() => Promise.reject(new Error('offline')))).resolves.toBeUndefined();
  });

  it('stands in with the current settings when no version holds what ran', () => {
    const found = tarsAgentSettingsAt(agent, '2026-12-06T00:00:00Z', 'unknown');
    expect(found).toMatchObject({ settings: agent, atRun: false, version: null });
  });
});

/** The real save and restore, whose timestamps and stored shape the matching depends on. */
describe('against LibreChat’s own version history', () => {
  let mongo: MongoMemoryServer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    createModels(mongoose);
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  const author = new mongoose.Types.ObjectId();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  /** One agent, and a turn on it as the mirror records one. */
  const agentNamed = (id: string) => {
    const db = createMethods(mongoose);
    const turn = async () => {
      await pause();
      const at = Date.now();
      const fingerprint = await readTarsAgentFingerprint(id, at, db.getAgent);
      await pause();
      return { at: new Date(at).toISOString(), fingerprint };
    };
    return { db, filter: { id }, turn };
  };

  /** A restore keeps a field the old version never had, so the result is no version at all. */
  it('claims no version for a restore that mixed two', async () => {
    const { db, filter, turn } = agentNamed('agent_mixed');
    await db.createAgent({ ...filter, provider: 'openAI', model: 'one', author });
    await db.updateAgent(filter, { model: 'two', instructions: 'Be brief' });
    await db.revertAgentVersion(filter, 0);
    const { at, fingerprint } = await turn();
    const read = async () =>
      (await db.getAgent(filter, TARS_AGENT_HISTORY_FIELDS)) as TarsAgentHistory;

    const now = tarsAgentSettingsAt(await read(), at, fingerprint);
    expect(now).toMatchObject({ atRun: true, version: null });
    expect(now.settings).toMatchObject({ model: 'one', instructions: 'Be brief' });
    await db.updateAgent(filter, { model: 'three' });
    const later = tarsAgentSettingsAt(await read(), at, fingerprint);
    expect(later).toMatchObject({ atRun: false, version: null });
  });

  it('finds the version a turn ran across edits, a restore and a save that changed nothing', async () => {
    const { db, filter, turn } = agentNamed('agent_versions');
    const tools = ['web_search'];
    await db.createAgent({
      ...filter,
      provider: 'openAI',
      model: 'one',
      instructions: 'Be thorough',
      tools,
      author,
    });
    const first = await turn();
    await db.updateAgent(filter, { model: 'two', instructions: 'Be brief' });
    const second = await turn();
    await db.updateAgent(filter, { model: 'two' });
    const resaved = await turn();
    await db.revertAgentVersion(filter, 0);
    const restored = await turn();
    await db.updateAgent(filter, { model: 'three' });

    const stored = await db.getAgent(filter, TARS_AGENT_HISTORY_FIELDS);
    const history = stored as TarsAgentHistory;
    const found = [first, second, resaved, restored].map(({ at, fingerprint }) => {
      const { settings, version, atRun } = tarsAgentSettingsAt(history, at, fingerprint);
      return [settings.model, version, atRun];
    });
    expect(found).toEqual([
      ['one', 1, true],
      ['two', 2, true],
      ['two', 2, true],
      ['one', 1, true],
    ]);
    /** Time alone cannot see the restore: what the fingerprint is recorded for. */
    const guessed = tarsAgentSettingsAt(history, restored.at);
    expect(guessed.settings.model).toBe('two');
    /** A guess gets no number, not even where it happens to be right. */
    expect(guessed.version).toBeNull();
    expect(tarsAgentSettingsAt(history, first.at).version).toBeNull();
  });
});

describe('what the settings link to', () => {
  it('lists handoffs from this agent only, once each, and subagents only while enabled', () => {
    const linked = tarsLinkedAgentIds('agent_a', {
      edges: [
        { from: 'agent_a', to: ['agent_b', 'agent_b'] },
        { from: ['agent_a'], to: 'agent_c', edgeType: 'direct' },
        { from: 'agent_b', to: 'agent_d' },
      ],
      subagents: { enabled: false, agent_ids: ['agent_e'] },
    });
    expect(linked).toEqual({ handoffs: ['agent_b'], subagents: [] });
    expect(tarsLinkedAgentIds('agent_a', {})).toEqual({ handoffs: [], subagents: [] });
  });

  it('names picked skills only when the agent is limited to a selection', () => {
    const on = { skills: ['s1'], skills_enabled: true };
    expect(tarsPickedSkillIds({ ...on, skills_scope: SkillsScope.selected })).toEqual(['s1']);
    expect(tarsPickedSkillIds({ ...on, skills_scope: SkillsScope.all })).toEqual([]);
    expect(tarsPickedSkillIds({ ...on, skills_enabled: false })).toEqual([]);
    expect(tarsPickedSkillIds({})).toEqual([]);
  });
});

it('shows an agent that was never configured without failing', () => {
  const shown = toTarsTraceAgent(
    'agent_a',
    { settings: {}, atRun: true, changedSince: false, version: null },
    NO_NAMES,
  );
  expect(shown).toMatchObject({
    updated_at: null,
    description: null,
    tools: [],
    skills: [],
    knowledge_bases: [],
  });
});

it('tells a linked prompt from the same agent without one, and shows no instructions', () => {
  const instructionsPrompt = {
    source: 'native' as const,
    groupId: 'group-1',
    selection: { type: 'production' as const },
  };
  const settings = { instructions: 'Left over', instructionsPrompt };
  const shown = toTarsTraceAgent(
    'agent_a',
    { settings, atRun: true, changedSince: false, version: null },
    NO_NAMES,
  );
  expect(JSON.stringify(shown)).not.toContain('Left over');
  /** Linking a prompt is a change of settings; agents without one keep their recorded digest. */
  const inline = { instructions: 'Left over' };
  expect(tarsAgentFingerprint(settings)).not.toBe(tarsAgentFingerprint(inline));
  expect(tarsAgentFingerprint({ ...inline, instructionsPrompt: null })).toBe(
    tarsAgentFingerprint(inline),
  );
  expect(TARS_AGENT_HISTORY_FIELDS.split(' ')).toContain('versions.instructionsPrompt');
});

it('reads no avatar or tool options of the versions', () => {
  const fields = TARS_AGENT_HISTORY_FIELDS.split(' ');
  expect(fields).toEqual(expect.arrayContaining(['id', 'versions.updatedAt', 'versions.tools']));
  expect(fields).not.toContain('versions');
});
