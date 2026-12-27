import { useForm } from 'react-hook-form';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { StartModel } from '~/utils/startModel';
import type { AgentForm } from '~/common';
import useNewAgentModel from '../useNewAgentModel';

let mockStart: StartModel;
const mockOffered = jest.fn();
const mockRefresh = jest.fn();

jest.mock('~/hooks/Tars/useStartModel', () => ({
  __esModule: true,
  default: (enabled: boolean, offered?: string[]) => {
    mockOffered(enabled, offered);
    return enabled ? mockStart : { state: 'none' };
  },
}));
jest.mock('~/data-provider', () => ({ refreshTarsModels: () => mockRefresh() }));
jest.mock('~/utils', () => ({
  createProviderOption: (value: string) => ({ label: value, value }),
}));

const found: StartModel = { state: 'found', endpoint: 'google', model: 'gemini-3.8-flash' };
const filled = { provider: { label: 'google', value: 'google' }, model: 'gemini-3.8-flash' };
const blank = { provider: { label: '', value: '' }, model: '' };
const endpoints = ['openAI', 'google'];

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

function open(values: Partial<AgentForm> = {}, options: { isNew?: boolean } = {}) {
  return renderHook(
    ({ isNew = true }: { isNew?: boolean }) => {
      const methods = useForm<AgentForm>({ defaultValues: { ...blank, ...values } });
      const { dirtyFields } = methods.formState;
      useNewAgentModel(methods, { isNew, endpoints, tarsAuth: true });
      return { ...methods, dirtyFields };
    },
    { wrapper, initialProps: options },
  );
}

describe('useNewAgentModel', () => {
  beforeEach(() => {
    mockStart = found;
    mockOffered.mockClear();
    mockRefresh.mockClear();
  });

  it('starts a new agent on the default model without counting it as an edit', () => {
    const { result } = open();
    expect(result.current.getValues()).toMatchObject(filled);
    expect(result.current.dirtyFields).toEqual({});
    expect(mockOffered).toHaveBeenCalledWith(true, endpoints);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('fills it in once the lists arrive, keeping what was typed meanwhile', () => {
    mockStart = { state: 'pending' };
    const { result, rerender } = open();
    act(() => result.current.setValue('name', 'Helper'));
    expect(result.current.getValues()).toMatchObject(blank);

    mockStart = found;
    rerender({});
    expect(result.current.getValues()).toMatchObject({ ...filled, name: 'Helper' });
  });

  it('fills it in again each time the form is cleared for another agent', () => {
    const { result } = open();
    act(() => result.current.reset(blank));
    expect(result.current.getValues()).toMatchObject(filled);
  });

  it('keeps a model the author picked', () => {
    const { result, rerender } = open();
    act(() => {
      result.current.setValue('provider', 'openAI');
      result.current.setValue('model', 'gpt-5.4');
    });
    rerender({});
    expect(result.current.getValues()).toMatchObject({ provider: 'openAI', model: 'gpt-5.4' });
  });

  it.each([
    ['a saved agent, even one without a model', {}, { isNew: false }],
    ['a remote agent', { sdk_runtime: { id: 'remote' } as AgentForm['sdk_runtime'] }, {}],
  ])('leaves %s alone', (_name, values, options) => {
    const { result } = open(values, options);
    expect(result.current.getValues()).toMatchObject(blank);
  });

  it('leaves the choice to the author while no default is set', () => {
    mockStart = { state: 'none' };
    expect(open().result.current.getValues()).toMatchObject(blank);
  });
});
