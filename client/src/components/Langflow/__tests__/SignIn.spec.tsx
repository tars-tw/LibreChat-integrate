import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import WorkflowSignIn from '../SignIn';

let mockOutcomes: Array<{ ticket: string } | { status: number } | 'pending'> = [];
const mockMutate = jest.fn();
const mockOpenLangflow = jest.fn();

/** Mirrors react-query's mutation: a stable `mutate` that clears the last error, then settles. */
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
      if (outcome === 'pending') {
        return;
      }
      if (outcome && 'ticket' in outcome) {
        optionsRef.current.onSuccess?.(outcome);
        return;
      }
      setError({ response: { status: outcome?.status ?? 500 } });
    }, []);
    return { isError: error !== undefined, error, mutate };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

let mockHost: Window | null = null;
let mockAck: (() => void) | undefined;
const mockRequestReauth = jest.fn();
jest.mock('../reauth', () => ({
  framingPage: () => mockHost,
  requestReauth: (host: Window, next: string | undefined, onAck: () => void) => {
    mockRequestReauth(host, next);
    mockAck = onAck;
    return () => undefined;
  },
}));

jest.mock('~/utils/langflow', () => ({
  ...jest.requireActual('~/utils/langflow'),
  openLangflow: (url: string) => mockOpenLangflow(url),
}));

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <WorkflowSignIn />
    </MemoryRouter>,
  );

beforeEach(() => {
  mockHost = null;
  mockAck = undefined;
  mockRequestReauth.mockClear();
  mockOutcomes = [];
  mockMutate.mockClear();
  mockOpenLangflow.mockClear();
});

describe('WorkflowSignIn', () => {
  it("signs the person in (an admin to the system account) and returns to Langflow's page", () => {
    mockOutcomes = [{ ticket: 'tk-1' }];
    renderAt('/workflow/sign-in?next=%2Fflow%2Fabc');

    expect(mockMutate).toHaveBeenCalledWith({ type: 'system-for-admin' });
    expect(mockOpenLangflow).toHaveBeenCalledWith(
      'http://localhost:7860/api/v1/tars/sso?ticket=tk-1&next=%2Fflow%2Fabc',
    );
  });

  it('says what it is doing while the ticket is on its way', () => {
    mockOutcomes = ['pending'];
    renderAt('/workflow/sign-in');

    expect(screen.getByRole('status')).toHaveTextContent('com_ui_langflow_signing_in');
    expect(mockOpenLangflow).not.toHaveBeenCalled();
  });

  it('explains a refusal and offers no retry for it', () => {
    mockOutcomes = [{ status: 403 }];
    renderAt('/workflow/sign-in');

    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_langflow_no_access');
    expect(screen.queryByRole('button', { name: 'com_ui_retry' })).not.toBeInTheDocument();
    expect(mockOpenLangflow).not.toHaveBeenCalled();
  });

  it('retries a passing failure', async () => {
    mockOutcomes = [{ status: 500 }, { ticket: 'tk-2' }];
    renderAt('/workflow/sign-in');

    await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));

    expect(mockOpenLangflow).toHaveBeenCalledWith(
      'http://localhost:7860/api/v1/tars/sso?ticket=tk-2',
    );
  });

  describe("inside the Workflow page's iframe", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      mockHost = {} as Window;
    });
    afterEach(() => jest.useRealTimers());

    it('leaves the sign-in to the Workflow page, which keeps its chosen workspace', () => {
      renderAt('/workflow/sign-in?next=%2Fflow%2Fabc');

      expect(mockRequestReauth).toHaveBeenCalledWith(mockHost, '/flow/abc');
      mockAck?.();
      jest.advanceTimersByTime(5000);

      expect(mockMutate).not.toHaveBeenCalled();
      expect(mockOpenLangflow).not.toHaveBeenCalled();
    });

    it('signs in itself when no Workflow page answers', () => {
      mockOutcomes = [{ ticket: 'tk-3' }];
      renderAt('/workflow/sign-in');

      jest.advanceTimersByTime(2000);

      expect(mockMutate).toHaveBeenCalledWith({ type: 'system-for-admin' });
      expect(mockOpenLangflow).toHaveBeenCalledWith(
        'http://localhost:7860/api/v1/tars/sso?ticket=tk-3',
      );
    });
  });
});
