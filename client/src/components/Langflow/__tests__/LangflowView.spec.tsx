import React from 'react';
import { RecoilRoot } from 'recoil';
import { ThemeContext } from '@librechat/client';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LangflowView from '../LangflowView';
import store from '~/store';

type MockOption = { value?: string; label?: string; divider?: boolean };

let mockOutcomes: Array<{ ticket: string } | { status: number }> = [];
let mockUser: { role: string } = { role: 'USER' };
const mockMutate = jest.fn();

/**
 * Mirrors react-query's mutation: a stable `mutate` that clears the last error, then settles.
 * The ticket outcome is decided per call so a retry can succeed after a failure.
 */
jest.mock('~/data-provider', () => ({
  useTarsWorkflowTicketMutation: (options: { onSuccess?: (data: { ticket: string }) => void }) => {
    const { useCallback, useRef, useState } = jest.requireActual<typeof import('react')>('react');
    const [error, setError] = useState<unknown>(undefined);
    const optionsRef = useRef(options);
    optionsRef.current = options;
    const mutate = useCallback((actAs?: unknown) => {
      mockMutate(actAs);
      setError(undefined);
      const outcome = mockOutcomes.shift();
      if (outcome && 'ticket' in outcome) {
        optionsRef.current.onSuccess?.(outcome);
        return;
      }
      setError({ response: { status: outcome?.status ?? 500 } });
    }, []);
    return { isError: error !== undefined, error, mutate };
  },
  useTarsWorkflowAccountsQuery: () => ({
    data: [{ tarsId: 'u-42', username: 'alice', lastLoginAt: null }],
  }),
}));

/** The share dialog has its own spec; here it only shows which project it was opened for. */
jest.mock('../Share/Dialog', () => ({
  __esModule: true,
  default: ({ request }: { request: { projectId: string; projectName: string } | null }) =>
    request ? (
      <div data-testid="share-dialog">{`${request.projectId} ${request.projectName}`}</div>
    ) : null,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: mockUser }),
}));

/** A plain select stands in for the popover Dropdown, keeping the same value contract. */
jest.mock('@librechat/client', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    ...jest.requireActual('@librechat/client'),
    Dropdown: (props: { value: string; onChange: (v: string) => void; options: MockOption[] }) =>
      createElement(
        'select',
        {
          'aria-label': 'workspace',
          value: props.value,
          onChange: (event: { target: { value: string } }) => props.onChange(event.target.value),
        },
        props.options
          .filter((option) => !option.divider)
          .map((option) =>
            createElement('option', { key: option.value, value: option.value }, option.label),
          ),
      ),
  };
});

const LANGFLOW = 'http://localhost:7860';

const signInUrl = (ticket: string, theme = 'light', language = 'zh-Hant', next = '') =>
  `${LANGFLOW}/api/v1/tars/sso?ticket=${encodeURIComponent(ticket)}${next}#tars_theme=${theme}&tars_lang=${language}`;

/** The view on a page showing `theme`, its language seeded as LibreChat's own setting would be. */
const viewIn = (theme: 'light' | 'dark') => (
  <ThemeContext.Provider value={{ resolvedMode: theme } as React.ContextType<typeof ThemeContext>}>
    <LangflowView />
  </ThemeContext.Provider>
);

const renderView = ({
  theme = 'light',
  lang = 'zh-TW',
}: { theme?: 'light' | 'dark'; lang?: string } = {}) =>
  render(viewIn(theme), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <RecoilRoot initializeState={({ set }) => set(store.lang, lang)}>{children}</RecoilRoot>
    ),
  });

describe('LangflowView', () => {
  beforeEach(() => {
    mockOutcomes = [];
    mockUser = { role: 'USER' };
    mockMutate.mockClear();
  });

  it('loads Langflow through its sign-in address with a fresh ticket', () => {
    mockOutcomes = [{ ticket: 'ticket-1' }];

    renderView();

    expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute('src', signInUrl('ticket-1'));
    expect(mockMutate).toHaveBeenCalledWith(undefined);
  });

  it('offers no workspace switcher to anyone but an admin', () => {
    mockOutcomes = [{ ticket: 'ticket-1' }];

    renderView();

    expect(screen.queryByLabelText('workspace')).not.toBeInTheDocument();
  });

  it('lets an admin switch into the system account and back', async () => {
    mockUser = { role: 'ADMIN' };
    mockOutcomes = [{ ticket: 'own' }, { ticket: 'system' }, { ticket: 'own-again' }];

    renderView();
    const switcher = screen.getByLabelText('workspace');

    await userEvent.selectOptions(switcher, 'system');
    expect(mockMutate).toHaveBeenLastCalledWith({ type: 'system' });
    expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute('src', signInUrl('system'));

    await userEvent.selectOptions(switcher, 'self');
    expect(mockMutate).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute('src', signInUrl('own-again'));
  });

  it("lets an admin enter a user's workspace and keeps the switcher when that fails", async () => {
    mockUser = { role: 'ADMIN' };
    mockOutcomes = [{ ticket: 'own' }, { status: 404 }];

    renderView();
    await userEvent.selectOptions(screen.getByLabelText('workspace'), 'user:u-42');

    expect(mockMutate).toHaveBeenLastCalledWith({ type: 'user', tarsId: 'u-42' });
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_langflow_no_workspace');
    expect(screen.queryByRole('button', { name: 'com_ui_retry' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('workspace')).toBeInTheDocument();
  });

  it('explains a missing Workflow grant without offering a retry', () => {
    mockOutcomes = [{ status: 403 }];

    renderView();

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_langflow_no_access');
    expect(screen.queryByRole('button', { name: 'com_ui_retry' })).not.toBeInTheDocument();
    expect(screen.queryByTitle('com_ui_langflow')).not.toBeInTheDocument();
  });

  it('points at the administrator while sign-in is not configured', () => {
    mockOutcomes = [{ status: 503 }];

    renderView();

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_langflow_not_configured');
    expect(screen.queryByRole('button', { name: 'com_ui_retry' })).not.toBeInTheDocument();
  });

  it('asks for a new ticket for the same workspace on retry after a transient failure', async () => {
    mockOutcomes = [{ status: 502 }, { ticket: 'ticket-2' }];

    renderView();
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_langflow_signin_failed');

    await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));

    expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute('src', signInUrl('ticket-2'));
    expect(mockMutate).toHaveBeenCalledTimes(2);
  });

  it('opens the share dialog when the Workflow iframe asks, and only then', () => {
    mockOutcomes = [{ ticket: 'ticket-1' }];
    renderView();
    const frame = screen.getByTitle('com_ui_langflow') as HTMLIFrameElement;
    const projectId = '36caa181-5172-4d37-9eb9-3aced42e82c1';
    const data = { source: 'tars-workflow', type: 'share-project', projectId, projectName: 'P' };
    const post = (source: MessageEventSource | null, origin = 'http://localhost:7860') =>
      act(() => {
        window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
      });

    post(window);
    post(frame.contentWindow, 'http://evil.test');
    expect(screen.queryByTestId('share-dialog')).not.toBeInTheDocument();

    post(frame.contentWindow);
    expect(screen.getByTestId('share-dialog')).toHaveTextContent(`${projectId} P`);
  });

  it("opens Langflow in this page's theme and language", () => {
    mockOutcomes = [{ ticket: 'ticket-1' }];

    renderView({ theme: 'dark', lang: 'en-US' });

    expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute(
      'src',
      signInUrl('ticket-1', 'dark', 'en'),
    );
  });

  it('tells the iframe about a change instead of reloading it', () => {
    mockOutcomes = [{ ticket: 'ticket-1' }];
    const { rerender } = renderView();
    const frame = screen.getByTitle('com_ui_langflow') as HTMLIFrameElement;
    const post = jest.spyOn(frame.contentWindow as Window, 'postMessage').mockImplementation();
    const message = {
      source: 'tars-librechat',
      type: 'appearance',
      theme: 'dark',
      language: 'zh-Hant',
    };

    rerender(viewIn('dark'));
    expect(post.mock.calls).toEqual([[message, LANGFLOW]]);
    expect(frame).toHaveAttribute('src', signInUrl('ticket-1'));
    expect(mockMutate).toHaveBeenCalledTimes(1);

    /** A change made while the iframe was still loading reaches it once it has loaded. */
    fireEvent.load(frame);
    expect(post).toHaveBeenLastCalledWith(message, LANGFLOW);
    expect(post).toHaveBeenCalledTimes(2);
  });

  describe("when Langflow's session ends inside the iframe", () => {
    const askFromFrame = (data: unknown, source?: Window | null) => {
      const frame = screen.getByTitle('com_ui_langflow') as HTMLIFrameElement;
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data,
            origin: window.location.origin,
            source: source === undefined ? frame.contentWindow : source,
          }),
        );
      });
      return frame;
    };

    it("signs the iframe in again into the admin's chosen workspace, back to Langflow's page", async () => {
      mockUser = { role: 'ADMIN' };
      mockOutcomes = [{ ticket: 'own' }, { ticket: 'u42' }, { ticket: 'u42-again' }];
      renderView();
      await userEvent.selectOptions(screen.getByLabelText('workspace'), 'user:u-42');
      const ack = jest.spyOn(
        (screen.getByTitle('com_ui_langflow') as HTMLIFrameElement).contentWindow as Window,
        'postMessage',
      );

      askFromFrame({ type: 'tars:workflow-reauth', next: '/flow/abc' });

      expect(ack).toHaveBeenCalledWith(
        { type: 'tars:workflow-reauth-ack' },
        window.location.origin,
      );
      expect(mockMutate).toHaveBeenLastCalledWith({ type: 'user', tarsId: 'u-42' });
      expect(screen.getByTitle('com_ui_langflow')).toHaveAttribute(
        'src',
        signInUrl('u42-again', 'light', 'zh-Hant', '&next=%2Fflow%2Fabc'),
      );
      expect(screen.getByLabelText('workspace')).toHaveValue('user:u-42');
    });

    it('ignores messages that do not come from its own iframe', () => {
      mockOutcomes = [{ ticket: 'ticket-1' }];
      renderView();

      askFromFrame({ type: 'tars:workflow-reauth' }, window);
      askFromFrame({ type: 'something-else' });

      expect(mockMutate).toHaveBeenCalledTimes(1);
    });
  });
});
