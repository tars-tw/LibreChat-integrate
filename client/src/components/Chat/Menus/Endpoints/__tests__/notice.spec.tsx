import React from 'react';
import { render, screen } from '@testing-library/react';
import type { ModelsNotice } from '../notice';
import { ModelSelectorContent } from '../ModelSelector';
import { getModelsNotice } from '../notice';

let mockNotice: ModelsNotice = null;
let mockSearchResults: object[] | null = null;

jest.mock('@librechat/client', () => ({
  TooltipAnchor: ({ render: child }: { render: JSX.Element }) => child,
}));
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
jest.mock('~/hooks/useCatalogWarmup', () => ({ activateCatalog: jest.fn() }));
jest.mock('~/hooks/useKeyboardShortcuts', () => ({
  useShortcutHint: () => '',
  useShortcutAriaKey: () => '',
}));
jest.mock('../ModelSelectorContext', () => ({
  useModelSelectorContext: () => ({
    selectedValues: { endpoint: 'openAI', model: 'gpt-6-luna', modelSpec: '' },
    mappedEndpoints: [],
    modelSpecs: [],
    modelsNotice: mockNotice,
    searchResults: mockSearchResults,
  }),
}));
jest.mock('../utils', () => ({
  getSelectedIcon: () => null,
  getDisplayValue: () => 'gpt-6-luna',
}));
jest.mock('../components', () => ({
  renderModelSpecs: () => null,
  renderEndpoints: () => 'every model',
  renderSearchResults: () => 'every match',
  renderCustomGroups: () => null,
}));
jest.mock('../DialogManager', () => ({ __esModule: true, default: () => null }));
jest.mock('../CustomMenu', () => ({
  CustomMenu: ({ trigger, children }: { trigger: React.ReactNode; children: React.ReactNode }) => (
    <div>
      {trigger}
      <div data-testid="menu">{children}</div>
    </div>
  ),
}));

describe('the model menu while the allowed models are unknown', () => {
  beforeEach(() => {
    mockNotice = null;
    mockSearchResults = null;
  });

  it.each([
    ['loading', 'com_ui_tars_models_loading'],
    ['unavailable', 'com_ui_tars_models_unavailable'],
  ] as const)('offers no model, searched or not, when %s', (notice, text) => {
    mockNotice = notice;
    const { rerender } = render(<ModelSelectorContent />);
    expect(screen.getByTestId('menu').textContent).toBe(text);

    mockSearchResults = [{}];
    rerender(<ModelSelectorContent />);
    expect(screen.getByTestId('menu').textContent).toBe(text);
    expect(screen.getByTestId('model-selector-button')).toHaveTextContent('gpt-6-luna');
  });

  it('lists the models once they are known', () => {
    const { rerender } = render(<ModelSelectorContent />);
    expect(screen.getByTestId('menu')).toHaveTextContent('every model');

    mockSearchResults = [{}];
    rerender(<ModelSelectorContent />);
    expect(screen.getByTestId('menu')).toHaveTextContent('every match');
  });
});

describe('getModelsNotice', () => {
  it('speaks up only for a TARS user whose list is not read', () => {
    expect(getModelsNotice({ enabled: false, known: false, failed: false })).toBeNull();
    expect(getModelsNotice({ enabled: true, known: true, failed: true })).toBeNull();
    expect(getModelsNotice({ enabled: true, known: false, failed: false })).toBe('loading');
    expect(getModelsNotice({ enabled: true, known: false, failed: true })).toBe('unavailable');
  });
});
