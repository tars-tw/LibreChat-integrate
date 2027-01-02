import React, { useState } from 'react';
import { RecoilRoot } from 'recoil';
import { useForm } from 'react-hook-form';
import { render, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Tools, Constants, EModelEndpoint, LocalStorageKeys } from 'librechat-data-provider';
import type { ExtendedFile, ChatFormValues } from '~/common';
import { getFilesDraft, getComposerDraftId, getAskAnswerDraftId } from '~/utils/drafts';
import { beginFileSearchUpload, completeFileSearchUpload } from '~/hooks/Files/search';
import { getFileSearchChoice, clearFileSearchChoices } from '~/utils/choices';
import BadgeRowProvider, { useBadgeRowContext } from '../BadgeRowContext';
import { ChatFormProvider } from '~/Providers/ChatFormContext';
import { useAutoSave } from '~/hooks/Input/useAutoSave';
import { ephemeralAgentByConvoId } from '~/store';

/**
 * `BadgeRowProvider` is an inline child of `ChatForm`, which re-renders on every
 * keystroke in the composer. Its context value is memoized for exactly that
 * reason, but a memo is only worth as much as its dependencies, and two of them
 * were hooks handing back a fresh object literal every render. The value changed
 * on each character typed, and every consumer of it rebuilt: the palette's whole
 * tool, skill and MCP server catalog, per keystroke.
 */

const mockUser = { id: 'user', tenantId: 'tenant' };
jest.mock('~/hooks/AuthContext', () => ({
  ...jest.requireActual('~/hooks/AuthContext'),
  useAuthContext: () => ({ user: mockUser }),
}));

/* Held outside the factory so it is one function for the whole test, the way
   the real `ToastProvider` sits above the composer and does not re-render with
   it. A fresh `showToast` per render would be the mock's instability, not the
   provider's. */
const mockShowToast = jest.fn();
jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: mockShowToast }),
}));

/* The suite-wide `react-i18next` stub builds a new `t` on every render, which
   the real one does not: it holds `t` in state and replaces it only when the
   language or namespace changes. Left as-is, every `useLocalize` consumer here
   would look unstable for a reason that does not exist outside the tests. */
const mockTranslate = (key: string) => key;
const mockToolAuth: { authenticated: boolean; missingKeyProvider?: string } = {
  authenticated: false,
};
let mockCachedFiles: object[] = [];
let mockStartupConfig: { openAINativeWebSearch?: boolean } | undefined;
jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({ t: mockTranslate, i18n: { changeLanguage: jest.fn() } }),
}));

/* Startup config and the server catalog are external HTTP queries. Their
   contents do not matter to this identity test, and leaving them live lets a
   rejected `/api/config` request report after Jest has torn the test down. */
jest.mock('~/data-provider', () => ({
  ...jest.requireActual('~/data-provider'),
  useGetEndpointsQuery: () => ({ data: undefined }),
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
  useMCPServersQuery: () => ({ data: undefined, isLoading: false }),
  useVerifyAgentToolAuth: () => ({ data: mockToolAuth }),
  useGetFiles: () => ({ data: mockCachedFiles }),
}));

/* The pwc_tars switches read the signed-in user and the chat's brain, which the app
   provides from `AuthContextProvider` and `ChatContext` above the composer. No user and
   no brain keep them idle; both are held outside the factories so they stay stable. */
const mockAuthContext = { user: undefined, isAuthenticated: false };
jest.mock('~/hooks/AuthContext', () => ({
  ...jest.requireActual('~/hooks/AuthContext'),
  useAuthContext: () => mockAuthContext,
}));
const mockSelectedDomain = { selectedId: '', selectedDomain: undefined, domains: [] };
jest.mock('~/components/Chat/Menus/Tars/domain', () => ({
  ...jest.requireActual('~/components/Chat/Menus/Tars/domain'),
  useSelectedTarsDomain: () => mockSelectedDomain,
}));

type DraftScope = { index?: number; isSubmitting?: boolean; draftId?: string };

function renderProvider(initialId = 'convo-badge-row', restoreDraft = false, initiallyOff = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 0 } },
  });
  let value: ReturnType<typeof useBadgeRowContext>;
  const Consumer = () => {
    value = useBadgeRowContext();
    return null;
  };
  let scope: DraftScope = {};
  let stage: (file: ExtendedFile) => void = () => undefined;
  let restoredFiles = new Map<string, ExtendedFile>();
  function DraftOwner({ id }: { id: string }) {
    const [files, setFiles] = useState(new Map<string, ExtendedFile>());
    stage = (file) => setFiles(new Map([[file.file_id, file]]));
    restoredFiles = files;
    useAutoSave({ conversationId: id, files, setFiles, ...scope });
    return null;
  }
  function Form({ id }: { id: string }) {
    const methods = useForm<ChatFormValues>({ defaultValues: { text: '' } });
    return (
      <ChatFormProvider {...methods}>
        <DraftOwner id={id} />
      </ChatFormProvider>
    );
  }
  const Tree = ({ marker, id }: { marker: number; id: string }) => (
    <QueryClientProvider client={client}>
      <RecoilRoot
        initializeState={({ set }) => {
          if (initiallyOff) set(ephemeralAgentByConvoId(initialId), { file_search: false });
        }}
      >
        <BadgeRowProvider conversationId={id} endpoint={endpoint}>
          {/* Re-rendered along with the provider, the way `Bar` is. */}
          <span>{marker}</span>
          <Consumer />
          {restoreDraft && <Form id={id} />}
        </BadgeRowProvider>
      </RecoilRoot>
    </QueryClientProvider>
  );
  let id = initialId;
  let endpoint: string | undefined;
  const { rerender, unmount } = render(<Tree marker={0} id={id} />);
  return {
    getValue: () => value,
    unmount,
    switchEndpoint: (next: string) => {
      endpoint = next;
      rerender(<Tree marker={0} id={id} />);
    },
    retype: (marker: number) => rerender(<Tree marker={marker} id={id} />),
    navigate: (next: string, nextScope: DraftScope = {}) => {
      id = next;
      scope = nextScope;
      rerender(<Tree marker={0} id={id} />);
    },
    stage: (file: ExtendedFile) => stage(file),
    files: () => restoredFiles,
  };
}

describe('File Search deferred upload effects', () => {
  beforeEach(() => {
    localStorage.clear();
    clearFileSearchChoices();
    mockCachedFiles = [];
  });

  const file = (): ExtendedFile => ({
    file_id: 'pending-search',
    type: 'text/plain',
    progress: 0.2,
    size: 5,
    tool_resource: 'file_search',
  });
  const persisted = {
    file_id: 'server-search',
    temp_file_id: 'pending-search',
    filename: 'search.txt',
    filepath: '/files/search.txt',
    type: 'text/plain',
    bytes: 5,
    embedded: true,
    llmDeliveryPath: 'none',
  };

  it.each([
    ['passive', true, false],
    ['disable', false, true],
    ['disable-then-enable', true, true],
  ] as const)(
    'preserves explicit ordering through real navigation effects (%s)',
    async (action, enabled, sameMs) => {
      const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
      const view = renderProvider('origin', true, true);
      act(() => view.stage(file()));
      const toggle = view.getValue()?.fileSearch;
      if (!toggle) throw new Error('Missing real File Search toggle');
      const intent = beginFileSearchUpload('pending-search', 'origin');
      let resolveMutation: () => void = () => undefined;
      let activated = false;
      const mutation = new Promise<void>((resolve) => {
        resolveMutation = resolve;
      });
      const completion = mutation.then(() => {
        activated = completeFileSearchUpload(
          'pending-search',
          'origin',
          intent.persisted ? undefined : intent.choiceRevision,
        );
        if (activated) toggle.setEphemeralAgent((previous) => ({ ...previous, file_search: true }));
      });
      if (!sameMs) clock.mockReturnValue(2000);
      act(() => view.navigate('new'));
      if (!sameMs) clock.mockReturnValue(3000);
      act(() => view.navigate('origin'));
      expect(localStorage.getItem(`${LocalStorageKeys.LAST_FILE_SEARCH_TOGGLE_}origin`)).toBe(
        'false',
      );
      expect(getFileSearchChoice('origin')).toBeNull();
      if (action !== 'passive')
        act(() => view.getValue()?.fileSearch.handleChange({ value: false }));
      if (action === 'disable-then-enable')
        act(() => view.getValue()?.fileSearch.handleChange({ value: true }));
      await act(async () => {
        resolveMutation();
        await completion;
      });
      expect(activated).toBe(enabled);
      expect(view.getValue()?.fileSearch.isToolEnabled).toBe(enabled);
      mockCachedFiles = [persisted];
      act(() => view.retype(1));
      expect(view.files().get('pending-search')?.file_id).toBe('server-search');
      act(() => view.navigate('new'));
      act(() => view.navigate('origin'));
      expect(view.getValue()?.fileSearch.isToolEnabled).toBe(enabled);
      view.unmount();
      const reloaded = renderProvider('origin', true);
      expect(reloaded.getValue()?.fileSearch.isToolEnabled).toBe(enabled);
      reloaded.unmount();
      clock.mockRestore();
    },
  );

  it.each<{ owner: string; scope: DraftScope }>([
    { owner: 'origin', scope: {} },
    { owner: 'origin', scope: { isSubmitting: true } },
    { owner: 'new', scope: { index: 1 } },
    { owner: 'origin', scope: { draftId: getAskAnswerDraftId('question') } },
  ])('keeps draft ownership across repeated navigation (%j)', ({ owner, scope }) => {
    const view = renderProvider(owner, true, true);
    act(() => view.navigate(owner, scope));
    const draftId =
      scope.draftId ?? getComposerDraftId(scope.index ?? 0, owner, scope.isSubmitting ?? false);
    act(() => view.stage(file()));
    beginFileSearchUpload('pending-search', owner);
    for (let visit = 0; visit < 3; visit++) {
      act(() => view.navigate('away'));
      expect(getFilesDraft(draftId).fileIds).toContain('pending-search');
      expect(getFilesDraft('away').fileIds).not.toContain('pending-search');
      act(() => view.navigate(owner, scope));
      expect(getFilesDraft(draftId).fileIds).toContain('pending-search');
    }
    mockCachedFiles = [persisted];
    act(() => view.retype(1));
    expect(view.files().get('pending-search')?.file_id).toBe('server-search');
    expect(view.getValue()?.fileSearch.isToolEnabled).toBe(true);
    view.unmount();
  });

  it('honors an explicit disable when intent storage is unavailable', () => {
    const view = renderProvider('origin', false, true);
    const write = Storage.prototype.setItem;
    const unavailable = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key.startsWith('file-search-upload:') || key.startsWith('file-search-choice:')) {
        throw new Error('Storage unavailable');
      }
      write.call(this, key, value);
    });
    const intent = beginFileSearchUpload('pending-search', 'origin');
    expect(intent.persisted).toBe(false);
    act(() => view.getValue()?.fileSearch.handleChange({ value: false }));
    expect(completeFileSearchUpload('pending-search', 'origin', intent.choiceRevision)).toBe(false);
    unavailable.mockRestore();
    view.unmount();
  });

  it('restores a pending explicit intent after reload without a surviving mutation callback', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
    const first = renderProvider('origin', true, true);
    act(() => first.stage(file()));
    beginFileSearchUpload('pending-search', 'origin');
    act(() => first.navigate('new'));
    first.unmount();
    clock.mockReturnValue(2000);
    mockCachedFiles = [persisted];
    const reloaded = renderProvider('origin', true);
    expect(reloaded.files().get('pending-search')?.file_id).toBe('server-search');
    expect(reloaded.getValue()?.fileSearch.isToolEnabled).toBe(true);
    reloaded.unmount();
    clock.mockRestore();
  });
});

describe('BadgeRowProvider', () => {
  it('recovers completed explicit uploads on reload without overriding a later disable', () => {
    localStorage.clear();
    beginFileSearchUpload('upload-id', 'convo-badge-row');
    expect(completeFileSearchUpload('upload-id', 'convo-badge-row')).toBe(true);
    const first = renderProvider();
    expect(first.getValue()?.fileSearch.isToolEnabled).toBe(true);
    act(() => first.getValue()?.fileSearch.setToggleState(false));
    first.unmount();
    const reloaded = renderProvider();
    expect(reloaded.getValue()?.fileSearch.isToolEnabled).toBe(false);
    reloaded.unmount();
    localStorage.clear();
  });

  it('hands consumers the same value across a parent re-render', () => {
    const { getValue, retype } = renderProvider();
    const first = getValue();
    retype(1);
    expect(getValue()).toBe(first);
    retype(2);
    expect(getValue()).toBe(first);
  });

  /* The two that were rebuilding: both are carried into the context value
     whole, so an unstable reference from either defeats the memo by itself. */
  it('keeps the search form and MCP manager referentially stable', () => {
    const { getValue, retype } = renderProvider();
    const first = getValue();
    retype(1);

    const last = getValue();
    expect(last?.searchApiKeyForm).toBe(first?.searchApiKeyForm);
    expect(last?.mcpServerManager).toBe(first?.mcpServerManager);
  });

  /* Without this the cases above would still pass against a provider that had
     stopped providing: every value would be `undefined`, and identical. */
  it('is undefined outside the provider, and an object inside it', () => {
    let outside: unknown = 'unset';
    const Consumer = () => {
      outside = useBadgeRowContext();
      return null;
    };
    render(<Consumer />);
    expect(outside).toBeUndefined();

    const { getValue } = renderProvider();
    expect(getValue()).toEqual(expect.objectContaining({ conversationId: 'convo-badge-row' }));
  });

  it('unpins web search while its admin-managed key is missing, and only then', () => {
    const pinKey = `${LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_}pinned`;
    localStorage.setItem(pinKey, 'true');
    const kept = renderProvider();
    expect(kept.getValue()?.webSearch.isPinned).toBe(true);
    kept.unmount();

    mockToolAuth.missingKeyProvider = 'Tavily';
    try {
      const unpinned = renderProvider();
      expect(unpinned.getValue()?.webSearch.isPinned).toBe(false);
      expect(localStorage.getItem(pinKey)).toBe('false');
      unpinned.unmount();
    } finally {
      delete mockToolAuth.missingKeyProvider;
      localStorage.clear();
    }
  });
});

/**
 * `endpoints.openAI.nativeWebSearch` lets OpenAI models search on OpenAI's own tool, so the
 * switch works there while the search provider's admin-managed key is missing. No other
 * endpoint gets the exception.
 */
describe('BadgeRowProvider — OpenAI native web search', () => {
  beforeEach(() => {
    mockStartupConfig = { openAINativeWebSearch: true };
    mockToolAuth.missingKeyProvider = 'Tavily';
  });

  afterEach(() => {
    mockStartupConfig = undefined;
    delete mockToolAuth.missingKeyProvider;
    localStorage.clear();
  });

  const switchOn = (view: ReturnType<typeof renderProvider>) =>
    act(() => {
      view.getValue()?.webSearch.handleChange({ value: true });
    });

  it('switches web search on for an OpenAI model without the missing key', () => {
    const view = renderProvider('convo-native-openai');
    view.switchEndpoint(EModelEndpoint.openAI);
    switchOn(view);

    expect(view.getValue()?.nativeWebSearch).toBe(true);
    expect(view.getValue()?.webSearch.toggleState).toBe(true);
  });

  it('keeps every other endpoint locked', () => {
    const view = renderProvider('convo-native-google');
    view.switchEndpoint(EModelEndpoint.google);
    switchOn(view);

    expect(view.getValue()?.nativeWebSearch).toBe(false);
    expect(view.getValue()?.webSearch.toggleState).toBe(false);
  });

  it('keeps OpenAI locked while the switch is off in librechat.yaml', () => {
    mockStartupConfig = undefined;
    const view = renderProvider('convo-native-off');
    view.switchEndpoint(EModelEndpoint.openAI);
    switchOn(view);

    expect(view.getValue()?.nativeWebSearch).toBe(false);
    expect(view.getValue()?.webSearch.toggleState).toBe(false);
  });

  it('switches search off when the chat moves from OpenAI to an endpoint that needs the key', () => {
    const view = renderProvider('convo-native-move');
    view.switchEndpoint(EModelEndpoint.openAI);
    switchOn(view);
    view.switchEndpoint(EModelEndpoint.google);

    expect(view.getValue()?.webSearch.ephemeralAgent?.[Tools.web_search]).toBe(false);
  });

  it('restores the last chosen search country into the chat', () => {
    localStorage.setItem(
      `${LocalStorageKeys.LAST_WEB_SEARCH_COUNTRY_}convo-native-country`,
      '"JP"',
    );
    const view = renderProvider('convo-native-country');

    expect(view.getValue()?.webSearchCountry.toggleState).toBe('JP');
    expect(view.getValue()?.webSearch.ephemeralAgent?.web_search_country).toBe('JP');
  });

  it('keeps the web search pin while OpenAI models can still search', () => {
    const pinKey = `${LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_}pinned`;
    localStorage.setItem(pinKey, 'true');
    const view = renderProvider('convo-native-pin');

    expect(view.getValue()?.webSearch.isPinned).toBe(true);
  });
});

describe('BadgeRowProvider — 情境設計師 is turned on per chat', () => {
  afterEach(() => localStorage.clear());

  const designerOf = (view: ReturnType<typeof renderProvider>) =>
    view.getValue()?.scenarioDesigner.toggleState;
  const switchOn = (view: ReturnType<typeof renderProvider>) =>
    act(() => {
      view.getValue()?.scenarioDesigner.handleChange({ value: true });
    });

  it('starts a new chat with it off after it was on in the last new chat', () => {
    const first = renderProvider(Constants.NEW_CONVO);
    switchOn(first);
    expect(designerOf(first)).toBe(true);
    first.unmount();

    const next = renderProvider(Constants.NEW_CONVO);
    expect(designerOf(next)).toBe(false);
  });

  it('turns it off for the next new chat once the chat gets its own id', () => {
    const view = renderProvider(Constants.NEW_CONVO);
    switchOn(view);
    view.navigate('convo-designer-sent');
    view.navigate(Constants.NEW_CONVO);

    expect(designerOf(view)).toBe(false);
  });

  it('keeps it on in a conversation that turned it on, across a reload', () => {
    const first = renderProvider('convo-designer-kept');
    switchOn(first);
    first.unmount();

    const reloaded = renderProvider('convo-designer-kept');
    expect(designerOf(reloaded)).toBe(true);
  });

  it('still carries the other switches into the next new chat', () => {
    const first = renderProvider(Constants.NEW_CONVO);
    act(() => first.getValue()?.codeInterpreter.handleChange({ value: true }));
    first.unmount();

    const next = renderProvider(Constants.NEW_CONVO);
    expect(next.getValue()?.codeInterpreter.toggleState).toBe(true);
  });
});
