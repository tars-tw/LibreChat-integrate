import React from 'react';
import userEvent from '@testing-library/user-event';
import { dataService } from 'librechat-data-provider';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SysConfigTabs from '../Tabs';

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getTarsSysConfigs: jest.fn(),
      getTarsFileExtensions: jest.fn(),
    },
  };
});

const getParameters = jest.mocked(dataService.getTarsSysConfigs);
const getFormats = jest.mocked(dataService.getTarsFileExtensions);

const Address = () => <output data-testid="address">{useLocation().search}</output>;

function renderTabs(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <SysConfigTabs />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const parametersTab = () =>
  screen.getByRole('tab', { name: 'com_ui_tars_sys_config_tab_parameters' });
const formatsTab = () => screen.getByRole('tab', { name: 'com_ui_tars_sys_config_tab_formats' });

beforeEach(() => {
  jest.clearAllMocks();
  getParameters.mockResolvedValue({ sysConfigs: [] });
  getFormats.mockResolvedValue({
    extensions: [{ extension: 's2p', parse: true, description: '', source: 'admin' }],
    previewTokens: 2000,
  });
});

describe('SysConfigTabs', () => {
  it.each(['/system-config', '/system-config?tab=unknown'])(
    'opens the parameters for %s and leaves the formats unread',
    async (path) => {
      renderTabs(path);

      expect(parametersTab()).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByText('com_ui_tars_sys_config_empty')).toBeInTheDocument();
      expect(getFormats).not.toHaveBeenCalled();
    },
  );

  it('opens the file formats from the address, without reading the parameters', async () => {
    renderTabs('/system-config?tab=file-formats');

    expect(formatsTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('.s2p')).toBeInTheDocument();
    expect(getParameters).not.toHaveBeenCalled();
  });

  it('keeps the open tab in the address', async () => {
    renderTabs('/system-config');

    await userEvent.click(formatsTab());
    expect(await screen.findByText('.s2p')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('?tab=file-formats');

    await userEvent.click(parametersTab());
    expect(await screen.findByText('com_ui_tars_sys_config_empty')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();
  });
});
