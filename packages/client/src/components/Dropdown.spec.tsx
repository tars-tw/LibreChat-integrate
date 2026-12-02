import React, { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OGDialog, OGDialogContent, OGDialogTitle } from './OriginalDialog';
import Dropdown from './Dropdown';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const OPTIONS = [
  { value: 'system', label: 'System' },
  { value: '12h', label: '12-hour' },
  { value: '24h', label: '24-hour' },
];

describe('Dropdown accessible name', () => {
  it('announces the selected value alongside the field label', () => {
    // `aria-labelledby` REPLACES the trigger's child text, and that text is the
    // selected option: pointing it at the field label alone announced "Clock Format"
    // with no way to hear which format was selected.
    render(
      <>
        <span id="clock-label">{'Clock Format'}</span>
        <Dropdown value="24h" options={OPTIONS} aria-labelledby="clock-label" />
      </>,
    );

    expect(screen.getByRole('combobox', { name: 'Clock Format 24-hour' })).toBeInTheDocument();
  });

  it('does not reference the value span in iconOnly mode, where it never renders', () => {
    // Appending the span's id unconditionally left a dangling token in the
    // accessible-name computation whenever `iconOnly` dropped the span.
    render(
      <>
        <span id="clock-label">{'Clock Format'}</span>
        <Dropdown value="24h" options={OPTIONS} aria-labelledby="clock-label" iconOnly />
      </>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Clock Format' });
    expect(trigger.getAttribute('aria-labelledby')).toBe('clock-label');
  });

  it('falls back to the value alone when no label is supplied', () => {
    render(<Dropdown value="12h" options={OPTIONS} ariaLabel="Clock Format" />);

    // `ariaLabel` names it outright, so the labelled-by relationship stays off.
    expect(screen.getByRole('combobox', { name: 'Clock Format' })).toBeInTheDocument();
  });
});

describe('Dropdown shape', () => {
  const trigger = () => screen.getByRole('combobox', { name: 'Clock Format' });

  it('draws the trigger at the theme control radius when no shape is given', () => {
    render(<Dropdown value="12h" options={OPTIONS} ariaLabel="Clock Format" />);

    expect(trigger()).toHaveClass('rounded-theme-control');
    expect(trigger()).not.toHaveClass('rounded-xl');
  });

  it.each([
    ['default', 'rounded-lg'],
    ['theme', 'rounded-theme-control'],
    ['round', 'rounded-theme-control-round'],
  ] as const)('maps shape="%s" to %s, as Button does', (shape, radius) => {
    render(
      <Dropdown value="12h" options={OPTIONS} ariaLabel="Clock Format" shape={shape} disabled />,
    );

    expect(trigger()).toHaveClass(radius);
  });

  it('keeps the field radius on a field trigger whatever the shape', () => {
    render(
      <Dropdown
        value="12h"
        options={OPTIONS}
        ariaLabel="Clock Format"
        variant="field"
        shape="round"
      />,
    );

    expect(trigger()).toHaveClass('rounded-lg');
    expect(trigger()).not.toHaveClass('rounded-theme-control-round');
  });
});

describe('Dropdown compact recipe', () => {
  it('owns small-toolbar metrics without taking the selected value out of the accessible name', () => {
    render(
      <>
        <span id="sort-label">Sort</span>
        <Dropdown
          value="12h"
          options={OPTIONS}
          aria-labelledby="sort-label"
          variant="compact"
          shape="default"
          onChange={jest.fn()}
        />
      </>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Sort 12-hour' });
    expect(trigger).toHaveClass(
      'h-theme-button-compact',
      'px-2.5',
      'py-0',
      'text-xs',
      'transition-none',
      'rounded-lg',
    );
    expect(trigger).not.toHaveClass(
      'px-3',
      'py-2',
      'text-sm',
      'transition-colors',
      'transition-all',
    );
  });
});

describe('Dropdown ink', () => {
  const trigger = (variant?: 'field' | 'tray') => {
    render(<Dropdown value="24h" options={OPTIONS} ariaLabel="Clock" variant={variant} />);
    return screen.getByRole('combobox');
  };

  it('keeps the primary ink and its hover on a default trigger', () => {
    const plain = trigger();

    expect(plain).toHaveClass('text-text-primary', 'hover:text-text-primary', 'transition-colors');
    expect(plain).toHaveClass('motion-reduce:transition-none');
    expect(plain).not.toHaveClass('transition-all');
    expect(plain).not.toHaveClass('text-field-text');
  });

  it('draws the field of a tray with the border of an Input there', () => {
    const tray = trigger('tray');

    expect(tray).toHaveClass('text-field-text', 'border-border-medium');
    expect(tray).not.toHaveClass('border-border-control');
  });
});

describe('Dropdown icon-only trigger', () => {
  it('holds the square to the target minimum, like the icon Button', () => {
    render(<Dropdown value="24h" options={OPTIONS} ariaLabel="Clock" iconOnly />);

    expect(screen.getByRole('combobox')).toHaveClass(
      'size-theme-button',
      'min-h-theme-target',
      'min-w-theme-target',
    );
  });
});

describe('Dropdown list positioning', () => {
  const openList = async (props: Partial<React.ComponentProps<typeof Dropdown>>) => {
    render(
      <Dropdown
        value="a"
        onChange={jest.fn()}
        ariaLabel="Positioning"
        options={[{ value: 'a', label: 'Alpha' }]}
        {...props}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox', { name: /Positioning/ }));
    });
    return screen.findByRole('listbox');
  };

  it('caps a minimum width to the space the list has, as DropdownPopup does', async () => {
    const listbox = await openList({ minWidth: '12rem' });
    expect(listbox.style.minWidth).toBe(
      'min(12rem, calc(100vw - 1rem), var(--popover-available-width, 100vw))',
    );
  });

  it('leaves the minimum width to the stylesheet when none is given', async () => {
    const listbox = await openList({});
    expect(listbox.style.minWidth).toBe('');
  });
});

describe('Dropdown Escape inside a dialog', () => {
  it('closes only the list, leaving the dialog open', async () => {
    const onOpenChange = jest.fn();
    render(
      <OGDialog open onOpenChange={onOpenChange}>
        <OGDialogContent>
          <OGDialogTitle>{'Bind database'}</OGDialogTitle>
          <Dropdown
            value="a"
            onChange={jest.fn()}
            ariaLabel="Connection"
            options={[
              { value: 'a', label: 'Alpha' },
              { value: 'b', label: 'Beta' },
            ]}
          />
        </OGDialogContent>
      </OGDialog>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox', { name: /Connection/ }));
    });
    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(listbox).toHaveFocus());

    fireEvent.keyDown(listbox, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: /Connection/ })).toHaveAttribute(
        'aria-expanded',
        'false',
      ),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('Dropdown search', () => {
  function Searchable() {
    const [value, setValue] = useState('a');
    return (
      <Dropdown
        value={value}
        onChange={setValue}
        ariaLabel="Kind"
        searchable
        searchPlaceholder="Search kinds"
        options={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta' },
          { value: 'c', label: 'Gamma' },
        ]}
      />
    );
  }

  const reopen = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('combobox', { name: /Kind/ }));
    await screen.findByRole('listbox');
  };

  it('opens with every option again after a pick', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Searchable />);
    await reopen(user);
    await user.click(screen.getByRole('option', { name: 'Beta', hidden: true }));
    await reopen(user);
    expect(screen.getByRole('combobox', { name: 'Search kinds', hidden: true })).toHaveValue('');
    expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(3);
  });

  it('forgets what was typed once the list closes', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Searchable />);
    await reopen(user);
    await user.type(screen.getByRole('combobox', { name: 'Search kinds', hidden: true }), 'gam');
    await waitFor(() => expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(1));
    await user.click(screen.getByRole('option', { name: 'Gamma', hidden: true }));
    await reopen(user);
    expect(screen.getByRole('combobox', { name: 'Search kinds', hidden: true })).toHaveValue('');
    expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(3);
  });
});
