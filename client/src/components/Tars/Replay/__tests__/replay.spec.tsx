import { Provider, createStore } from 'jotai';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot, useRecoilValue, useSetRecoilState } from 'recoil';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocalStorageKeys, ReasoningEffort } from 'librechat-data-provider';
import {
  getReasoningStateKey,
  pendingQuotesByConvoId,
  pendingManualSkillsByConvoId,
  pendingReasoningOverrideFamily,
} from '@librechat/chat/react';
import type {
  TConversation,
  TEphemeralAgent,
  TTarsReplayFile,
  TTarsReplaySource,
} from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { ReplayInclude, ReplayPlan } from '../state';
import { forgetReplay, openReplay, readReplay } from '../session';
import { handedComposerFilesFamily } from '~/store/handoff';
import { movedReplayAtom, replayAtom } from '../state';
import { ephemeralAgentByConvoId } from '~/store';
import { holdSwitchDefaults } from '../defaults';
import ReplayDialog from '../Dialog';
import ReplayNotice from '../Notice';
import ReplayEntry from '../Entry';

const mockToast = jest.fn();
const mockCreate = jest.fn();
let mockSource: { data?: TTarsReplaySource; isError?: boolean; isInitialLoading?: boolean };
let mockAgent: { id: string } | undefined;
const mockSetDraft = jest.fn();
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));
jest.mock('~/hooks', () => {
  const localize = (key: string, values?: Record<string, string>) =>
    [key, ...Object.values(values ?? {})].join(' ');
  const isActive = ({ name }: { name: string }) => name !== 'off';
  return { useLocalize: () => localize, useSkillActiveState: () => ({ isActive }) };
});
jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  setDraft: (draft: unknown) => mockSetDraft(draft),
}));
jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      createTarsReplayConversation: (input: unknown) => mockCreate(input),
    },
  };
});
jest.mock('~/Providers', () => ({ useAgentsMapContext: () => undefined }));
const mockSkills = { pages: [{ skills: [{ name: 'mine' }, { name: 'off' }] }] };
jest.mock('~/data-provider', () => ({
  useGetAgentByIdQuery: () => ({ data: mockAgent }),
  useSkillsInfiniteQuery: () => ({ data: mockSkills }),
  useTarsReplaySourceQuery: () => mockSource,
  useGetStartupConfig: () => ({ data: {} }),
  useMCPServersQuery: () => ({ data: { tars_mine: {} } }),
  useTarsChatKnowledgeBasesQuery: () => ({ data: [{ id: 'kb1', name: 'HR' }] }),
}));

const WEB = `${LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_}new`;
const CODE = `${LocalStorageKeys.LAST_CODE_TOGGLE_}new`;

const plan: ReplayPlan = {
  messageId: 'm-0',
  settings: { endpoint: 'vLLM', model: 'qwen' },
  prompt: 'Hi & bye',
  picks: { quotes: [], manualSkills: [], reasoning: null },
  switches: { web_search: true, mcp: ['tars_mine'] },
  ragSelection: null,
  servers: [
    { id: 'tars_mine', name: 'Mine' },
    { id: 'tars_theirs', name: 'Theirs' },
  ],
  knowledgeBases: [
    { id: 'kb1', name: 'HR' },
    { id: 'kb2', name: 'Legal' },
  ],
  agentDrift: 'changed',
  history: [
    { role: 'user', text: 'Earlier' },
    { role: 'assistant', text: 'Reply' },
  ],
  memory: [{ memory_type: 'profile', content: 'Prefers tables' }],
  leftOut: ['parameters'],
  hasFiles: true,
};
const settingsOnly = { messages: 0, toolCalls: 0, files: 0, memories: 0 };
const everything = { history: true, tools: true, files: true, memory: true };

const marked = { ...plan.switches, tars_replay_of: 'm-0' };

let switches: Record<string, TEphemeralAgent | null> = {};
let setSaved: (value: TEphemeralAgent) => void;
function Probe() {
  switches = {
    new: useRecoilValue(ephemeralAgentByConvoId('new')),
    saved: useRecoilValue(ephemeralAgentByConvoId('saved')),
  };
  setSaved = useSetRecoilState(ephemeralAgentByConvoId('saved'));
  return null;
}

function setup(search = '', files: TTarsReplayFile[] = [], over: Partial<ReplayPlan> = {}) {
  const store = createStore();
  store.set(replayAtom, { plan: { ...plan, ...over }, carried: settingsOnly, files });
  const client = new QueryClient();
  const shell = (children: ReactNode) => (
    <QueryClientProvider client={client}>
      <RecoilRoot>
        <Provider store={store}>
          <MemoryRouter initialEntries={[`/c/new${search}`]}>{children}</MemoryRouter>
        </Provider>
      </RecoilRoot>
    </QueryClientProvider>
  );
  const tree = (id: string, sending = false, conversation: TConversation | null = null) =>
    shell(
      <>
        <ReplayNotice conversationId={id} conversation={conversation} sending={sending} />
        <Probe />
      </>,
    );
  const view = render(tree('new'));
  return {
    store,
    show: (id: string, sending?: boolean) => view.rerender(tree(id, sending)),
    leaveChat: () => view.rerender(shell(<Probe />)),
    open: (conversation: Partial<TConversation>, conversationId = 'new') =>
      view.rerender(tree(conversationId, false, conversation as TConversation)),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  mockToast.mockClear();
});

const noFiles = { question: 0, earlier: 0, missing: { question: [], earlier: [] } };
const sourceOf = (over: Partial<TTarsReplaySource>): TTarsReplaySource => ({
  available: true,
  messages: 2,
  textMessages: 2,
  toolCalls: 0,
  files: { question: 1, earlier: 2, missing: { question: [], earlier: ['old.pdf'] } },
  picks: plan.picks,
  ...over,
});
const copy: TTarsReplayFile = {
  file_id: 'copy-1',
  filename: 'a.csv',
  filepath: '/uploads/me/a.csv',
  type: 'text/csv',
  bytes: 3,
};

describe('ReplayNotice', () => {
  it("applies the turn's switches and lists what differs for this reader", () => {
    setup();
    expect(switches.new).toEqual(marked);
    expect(screen.getByText('com_ui_tars_replay_agent_changed')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_replay_missing_servers Theirs')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_replay_missing_knowledge Legal')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('com_ui_tars_replay_carried_settings');
  });

  it("hands the question's attachments to the new chat's composer", () => {
    const { store } = setup('', [copy]);
    expect(store.get(handedComposerFilesFamily('new'))?.get('copy-1')).toMatchObject({
      filename: 'a.csv',
      size: 3,
      progress: 1,
      attached: true,
    });
  });

  it("does not leave the question's attachments in the reader's next new chat", () => {
    const draft = `${LocalStorageKeys.FILES_DRAFT}new`;
    setup('', [copy]);
    localStorage.setItem(draft, JSON.stringify({ fileIds: ['copy-1'] }));
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(draft)).toBeNull();
  });

  it('waits until the chat has taken its URL settings', () => {
    setup('?endpoint=vLLM&prompt=Hi');
    expect(switches.new).toBeNull();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it("gives the reader's defaults back once the conversation holds the switches", async () => {
    localStorage.setItem(WEB, 'false');
    const { store, show } = setup();
    localStorage.setItem(WEB, 'true');
    localStorage.setItem(CODE, 'true');

    show('saved', true);
    expect(localStorage.getItem(WEB)).toBe('true');
    act(() => setSaved({ web_search: true }));

    await waitFor(() => expect(store.get(replayAtom)).toBeNull());
    expect(localStorage.getItem(WEB)).toBe('false');
    expect(localStorage.getItem(CODE)).toBeNull();
    expect(localStorage.getItem(`${LocalStorageKeys.LAST_MCP_}new`)).toBeNull();
    expect(switches).toEqual({ new: null, saved: { web_search: true } });
  });

  describe('when the reader leaves without sending', () => {
    const picks: ReplayPlan['picks'] = {
      quotes: ['An excerpt'],
      manualSkills: ['mine'],
      reasoning: null,
    };
    const open = () => {
      localStorage.setItem(WEB, 'false');
      const view = setup('', [], { picks });
      localStorage.setItem(WEB, 'true');
      return view;
    };
    const expectGone = ({ store }: ReturnType<typeof setup>) => {
      expect(localStorage.getItem(WEB)).toBe('false');
      expect(switches.new).toBeNull();
      expect(store.get(pendingQuotesByConvoId('new'))).toEqual([]);
      expect(store.get(pendingManualSkillsByConvoId('new'))).toEqual([]);
      /** Nothing is left listening to undo what the reader picks next. */
      localStorage.setItem(WEB, 'true');
      window.dispatchEvent(new Event('pagehide'));
      expect(localStorage.getItem(WEB)).toBe('true');
    };
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('drops the replay on opening a conversation with no switches', () => {
      const view = open();
      view.show('saved');
      expect(view.store.get(replayAtom)).toBeNull();
      expectGone(view);
    });

    it('drops it on leaving the chat', () => {
      const view = open();
      view.leaveChat();
      expect(view.store.get(replayAtom)).toBeNull();
      expectGone(view);
    });

    it('drops an unsettled replay if the reader leaves before the chat takes its URL settings', () => {
      const view = setup('?endpoint=vLLM&prompt=Hi');
      expect(view.store.get(replayAtom)).not.toBeNull();
      view.show('saved');
      expect(view.store.get(replayAtom)).toBeNull();
    });

    it('keeps it when only the composer is redrawn', () => {
      window.history.replaceState(null, '', '/c/new');
      const view = open();
      view.leaveChat();
      expect(view.store.get(replayAtom)).not.toBeNull();
      view.show('new');
      expect(screen.getByRole('status')).toBeInTheDocument();
      window.dispatchEvent(new Event('pagehide'));
    });
  });

  it('never throws over the defaults when the browser blocks storage', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const read = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    localStorage.setItem(WEB, 'true');
    expect(() => holdSwitchDefaults()()).not.toThrow();
    read.mockRestore();

    const restore = holdSwitchDefaults();
    const write = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(restore).not.toThrow();
    write.mockRestore();
    log.mockRestore();
  });

  it('gives them back when the tab closes with nothing sent', () => {
    localStorage.setItem(WEB, 'false');
    setup();
    localStorage.setItem(WEB, 'true');
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(WEB)).toBe('false');
  });

  it('can be dismissed, leaving the switches on and still applying deferred picks', async () => {
    const picks: ReplayPlan['picks'] = {
      quotes: [],
      manualSkills: [],
      reasoning: { key: 'reasoning_effort', value: ReasoningEffort.high },
    };
    const { store, open } = setup('', [], { picks });
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_dismiss' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(switches.new).toEqual(marked);
    open({ endpoint: 'vLLM' as TConversation['endpoint'], model: 'qwen' });
    const key = getReasoningStateKey('new', 0);
    expect(store.get(pendingReasoningOverrideFamily(key))).toEqual({
      key: 'reasoning_effort',
      value: ReasoningEffort.high,
    });
  });

  it('handles attachments with missing or image mime types without throwing', () => {
    const { store } = setup('', [
      { ...copy, file_id: 'no-type', type: undefined as unknown as string },
      { ...copy, file_id: 'img-1', type: 'image/png', filepath: '/images/u/img-1' },
    ]);
    const handed = store.get(handedComposerFilesFamily('new'));
    expect(handed?.get('no-type')?.preview).toBeUndefined();
    expect(handed?.get('img-1')?.preview).toBe('/images/u/img-1');
  });
});

describe('what the question was sent with', () => {
  const picks: ReplayPlan['picks'] = {
    quotes: ['An excerpt'],
    manualSkills: ['mine', 'off', 'theirs'],
    reasoning: { key: 'reasoning_effort', value: ReasoningEffort.high },
  };
  const held = (store: ReturnType<typeof createStore>) => ({
    quotes: store.get(pendingQuotesByConvoId('new')),
    manualSkills: store.get(pendingManualSkillsByConvoId('new')),
    reasoning: store.get(pendingReasoningOverrideFamily('new:0')) ?? null,
  });
  afterEach(() => {
    mockAgent = undefined;
  });

  it("waits with an agent's reasoning level until the agent is known", () => {
    const settings = { endpoint: 'agents', agent_id: 'agent_1' };
    const { store, open } = setup('', [], { picks, settings, switches: null });
    open({ endpoint: 'agents' as TConversation['endpoint'], agent_id: 'agent_1' });
    expect(held(store)).toEqual({ ...picks, reasoning: null });
    mockAgent = { id: 'agent_1' };
    open({ endpoint: 'agents' as TConversation['endpoint'], agent_id: 'agent_1' });
    expect(held(store)).toEqual(picks);
    expect(screen.getByText(/com_ui_tars_replay_missing_skills/)).toHaveTextContent(/off.*theirs/);
  });

  it('puts nothing back once the reader has sent or removed it', () => {
    const { store, open } = setup('', [], { picks });
    open({ endpoint: 'vLLM' as TConversation['endpoint'], model: 'other' });
    expect(held(store).reasoning).toBeNull();
    open({ endpoint: 'vLLM' as TConversation['endpoint'], model: 'qwen' });
    expect(held(store)).toEqual(picks);
    act(() => {
      store.set(pendingQuotesByConvoId('new'), []);
      store.set(pendingReasoningOverrideFamily('new:0'), undefined);
    });
    open({ endpoint: 'vLLM' as TConversation['endpoint'], model: 'qwen' });
    expect(held(store)).toMatchObject({ quotes: [], reasoning: null });
  });
});

it('keeps the reminder over a copied conversation until its question is sent there', () => {
  const { store, show } = setup();
  const carried = { messages: 2, toolCalls: 3, files: 0, memories: 0 };
  act(() => store.set(movedReplayAtom, { conversationId: 'saved', plan, carried }));
  show('saved');
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_tars_replay_carried_tools 3');
  show('saved', true);
  show('saved');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('keeps applying deferred picks when a copied conversation reminder is dismissed early', async () => {
  const picks: ReplayPlan['picks'] = {
    quotes: [],
    manualSkills: [],
    reasoning: { key: 'reasoning_effort', value: ReasoningEffort.high },
  };
  const { store, show, open } = setup();
  const carried = { messages: 2, toolCalls: 3, files: 0, memories: 0 };
  act(() =>
    store.set(movedReplayAtom, {
      conversationId: 'saved',
      plan: { ...plan, picks },
      carried,
    }),
  );
  show('saved');
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_dismiss' }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  open({ endpoint: 'vLLM' as TConversation['endpoint'], model: 'qwen' }, 'saved');
  const key = getReasoningStateKey('saved', 0);
  expect(store.get(pendingReasoningOverrideFamily(key))).toEqual({
    key: 'reasoning_effort',
    value: ReasoningEffort.high,
  });
});

describe('ReplayDialog', () => {
  const choose = (over: Partial<ReplayPlan> = {}) => {
    const onConfirm = jest.fn();
    render(<ReplayDialog plan={{ ...plan, ...over }} onClose={jest.fn()} onConfirm={onConfirm} />);
    const toggle = (name: string) =>
      screen.queryByRole('switch', { name: `com_ui_tars_replay_${name}` });
    const confirm = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_replay_confirm' }));
      return onConfirm.mock.calls[0]?.[0];
    };
    return { toggle, confirm, onConfirm };
  };
  beforeEach(() => {
    mockSource = { data: sourceOf({ messages: 2, toolCalls: 3 }) };
  });

  it('takes what the question was sent with from the stored message', async () => {
    const stored = { quotes: ['An excerpt'], manualSkills: [], reasoning: null };
    mockSource = { data: sourceOf({ picks: stored }) };
    const { confirm, onConfirm } = choose();
    await confirm();
    expect(onConfirm.mock.calls[0][1]).toEqual(stored);
    expect(screen.queryByText('com_ui_tars_replay_picks_gone')).not.toBeInTheDocument();
  });

  it('says so when the stored question is gone, and keeps what the trace has', async () => {
    mockSource = { data: sourceOf({ available: false, picks: null }) };
    const traced = { quotes: [], manualSkills: ['mine'], reasoning: null };
    const { confirm, onConfirm } = choose({ picks: traced });
    expect(screen.getByText('com_ui_tars_replay_picks_gone')).toBeInTheDocument();
    await confirm();
    expect(onConfirm.mock.calls[0][1]).toEqual(traced);
  });

  it('does not open before the stored question has been read', async () => {
    mockSource = { isInitialLoading: true };
    const { confirm, onConfirm } = choose();
    await confirm();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('brings everything along unless told otherwise', async () => {
    const { confirm } = choose();
    expect(screen.getByText('com_ui_tars_replay_tools_count 3')).toBeInTheDocument();
    expect(await confirm()).toEqual({ history: true, tools: true, files: true, memory: true });
  });

  it('names what always comes along, with no switch to turn it off', () => {
    const reasoning = { key: 'reasoning_effort', value: ReasoningEffort.high } as const;
    const picks = { quotes: ['An excerpt'], manualSkills: ['mine'], reasoning };
    mockSource = { data: sourceOf({ toolCalls: 3, picks }) };
    const { toggle } = choose();
    expect(screen.getByText('com_ui_tars_replay_always')).toBeInTheDocument();
    expect(toggle('settings')).toBeNull();
    for (const part of ['model_effort', 'switches', 'skills', 'quotes', 'question']) {
      expect(screen.getByText(new RegExp(`com_ui_tars_replay_carried_${part}`))).toBeVisible();
    }
    for (const help of ['history', 'tools', 'files', 'memory']) {
      const name = `com_ui_tars_replay_${help}_help`;
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'com_ui_tars_replay_confirm' })).toHaveFocus();
  });

  it('warns only when something differs or stays behind', () => {
    mockSource = { data: sourceOf({ files: { ...noFiles, question: 1 } }) };
    choose({ agentDrift: null, leftOut: [], servers: [], knowledgeBases: [] });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_replay_note')).toBeInTheDocument();
  });

  it('says why a switch cannot be used once the conversation is switched off', async () => {
    mockSource = { data: sourceOf({ toolCalls: 3, files: { ...noFiles, earlier: 2 } }) };
    const { toggle } = choose();
    expect(toggle('files')).toHaveAccessibleDescription('com_ui_tars_replay_files_count 2');
    await userEvent.click(toggle('history') as HTMLElement);
    expect(toggle('files')).toBeDisabled();
    expect(toggle('files')).toHaveAccessibleDescription('com_ui_tars_replay_files_need_history');
    expect(toggle('tools')).toHaveAccessibleDescription('com_ui_tars_replay_tools_need_history');
  });

  it('leaves the tool results behind with the conversation they belong to', async () => {
    const { toggle, confirm } = choose();
    await userEvent.click(toggle('history') as HTMLElement);
    await userEvent.click(toggle('memory') as HTMLElement);
    expect(toggle('tools')).toBeDisabled();
    expect(await confirm()).toEqual({ history: false, tools: false, files: true, memory: false });
  });

  it('keeps the message count when the conversation is switched off', async () => {
    mockSource = { data: sourceOf({ messages: 21, textMessages: 19, toolCalls: 3 }) };
    const { toggle } = choose();
    const count = (messages: number) =>
      screen.queryByText(`com_ui_tars_replay_history_count ${messages}`);
    expect(count(21)).toBeInTheDocument();
    await userEvent.click(toggle('history') as HTMLElement);
    expect(count(21)).toBeInTheDocument();
    await userEvent.click(toggle('history') as HTMLElement);
    await userEvent.click(toggle('tools') as HTMLElement);
    expect(count(19)).toBeInTheDocument();
  });

  it('says so when the original conversation is gone, and still brings its text', async () => {
    mockSource = { data: sourceOf({ available: false, messages: 0, textMessages: 0 }) };
    const { toggle, confirm } = choose();
    expect(toggle('tools')).toBeDisabled();
    expect(screen.getByText('com_ui_tars_replay_tools_gone')).toBeInTheDocument();
    expect(await confirm()).toEqual({ history: true, tools: false, files: true, memory: true });
  });

  it("counts the earlier messages' attachments only along with them", async () => {
    const { toggle, confirm } = choose();
    const count = (files: number) => screen.queryByText(`com_ui_tars_replay_files_count ${files}`);
    expect(count(3)).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_replay_files_missing old.pdf')).toBeInTheDocument();
    await userEvent.click(toggle('history') as HTMLElement);
    expect(count(1)).toBeInTheDocument();
    expect(screen.queryByText(/files_missing/)).not.toBeInTheDocument();
    expect(await confirm()).toMatchObject({ history: false, files: true });
  });

  it('does not offer attachments that are all gone, or could not be read', () => {
    mockSource = { data: sourceOf({ files: noFiles }) };
    const { toggle } = choose();
    expect(toggle('files')).not.toBeChecked();
    expect(toggle('files')).toBeDisabled();
    expect(toggle('files')).toHaveAccessibleDescription('com_ui_tars_replay_files_none');
  });

  it('says so when they could not be read', () => {
    mockSource = { isError: true };
    expect(choose().toggle('files')).toBeDisabled();
    expect(screen.getByText('com_ui_tars_replay_files_unread')).toBeInTheDocument();
  });

  it('offers only what the turn had', () => {
    mockSource = {};
    const { toggle } = choose({ history: [], memory: [], hasFiles: false });
    expect(toggle('files')).toBeNull();
    expect(toggle('history')).toBeNull();
    expect(toggle('tools')).toBeNull();
    expect(toggle('memory')).toBeNull();
  });
});

describe('ReplayEntry', () => {
  let location = '';
  const Where = () => {
    const { pathname, search } = useLocation();
    location = pathname + search;
    return null;
  };
  const enter = (include?: ReplayInclude) => {
    if (include) {
      sessionStorage.setItem('tarsReplay', JSON.stringify({ plan, include }));
    }
    const store = createStore();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecoilRoot>
          <Provider store={store}>
            <MemoryRouter initialEntries={['/audit/replay']}>
              <ReplayEntry />
              <Where />
              <Probe />
            </MemoryRouter>
          </Provider>
        </RecoilRoot>
      </QueryClientProvider>,
    );
    return store;
  };
  beforeEach(() => mockCreate.mockReset());

  it('moves on to a new chat that fills the question in without sending it', () => {
    const store = enter({ history: false, tools: false, files: false, memory: true });
    expect(location).toBe('/c/new?endpoint=vLLM&model=qwen&prompt=Hi+%26+bye');
    expect(store.get(replayAtom)?.carried).toEqual({ ...settingsOnly, memories: 1 });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('opens a conversation holding the earlier messages, switches and unsent question', async () => {
    mockCreate.mockResolvedValue({
      conversationId: 'saved',
      messages: 2,
      toolCalls: 3,
      files: [copy],
      fileCount: 3,
      missingFiles: ['gone.pdf'],
    });
    const store = enter(everything);
    await waitFor(() => expect(location).toBe('/c/saved'));
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        replayOf: 'm-0',
        settings: plan.settings,
        messages: plan.history,
        tools: true,
        files: true,
      }),
    );
    expect(store.get(handedComposerFilesFamily('saved'))?.size).toBe(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_tars_replay_files_missing gone.pdf' }),
    );
    expect(switches.saved).toEqual({ ...marked, tars_replay_memory: plan.memory });
    expect(mockSetDraft).toHaveBeenCalledWith({ id: 'saved', value: 'Hi & bye' });
    expect(store.get(movedReplayAtom)?.carried).toEqual({
      messages: 2,
      toolCalls: 3,
      files: 3,
      memories: 1,
    });
    expect(readReplay()).toBeNull();
  });

  it("opens a new chat with the question's attachments when the conversation stays behind", async () => {
    mockCreate.mockResolvedValue({
      conversationId: null,
      messages: 0,
      toolCalls: 0,
      files: [copy],
      fileCount: 1,
      missingFiles: [],
    });
    const store = enter({ history: false, tools: false, files: true, memory: false });
    await waitFor(() => expect(location).toContain('/c/new?'));
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ messages: [], files: true }));
    expect(store.get(replayAtom)).toMatchObject({ carried: { files: 1 }, files: [copy] });
  });

  it('falls back to the settings and question when the messages cannot be copied', async () => {
    mockCreate.mockRejectedValue(new Error('down'));
    const store = enter(everything);
    await waitFor(() => expect(location).toContain('/c/new?'));
    expect(store.get(replayAtom)?.carried.messages).toBe(0);
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });

  it('says so when the settings never arrived', () => {
    enter();
    expect(location).toBe('/c/new');
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });
});

describe('openReplay', () => {
  it('holds the plan only while the tab opens, and reports a blocked one', () => {
    const open = jest.spyOn(window, 'open').mockImplementation(() => {
      expect(readReplay()).toEqual({ plan, include: everything });
      return null;
    });
    expect(openReplay({ plan, include: everything }, '/audit/replay')).toBe('blocked');
    expect(readReplay()).toBeNull();
    open.mockRestore();
    forgetReplay();
  });

  it('opens no tab when the browser will not hold the request', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(window);
    const store = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(openReplay({ plan, include: everything }, '/audit/replay')).toBe('unstored');
    expect(open).not.toHaveBeenCalled();
    store.mockRestore();
    expect(openReplay({ plan, include: everything }, '/audit/replay')).toBe('opened');
    [open, log].forEach((spy) => spy.mockRestore());
  });

  it('still says the tab opened when the held request cannot be cleared', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(window);
    const remove = jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(openReplay({ plan, include: everything }, '/audit/replay')).toBe('opened');
    [open, remove, log].forEach((spy) => spy.mockRestore());
  });

  it.each([
    ['nothing', null],
    ['an empty object', {}],
    ['a plan with parts missing', { plan: { messageId: 'm-0', prompt: 'Hi' }, include: {} }],
    ['a list that is not one', { plan: { ...plan, memory: 'x' }, include: everything }],
  ])('reads %s as no replay', (_, held) => {
    sessionStorage.setItem('tarsReplay', JSON.stringify(held));
    expect(readReplay()).toBeNull();
  });
});
