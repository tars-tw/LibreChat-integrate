import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { TabsVariant } from './Tabs';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './Tabs';

const renderTabs = (variant?: TabsVariant) =>
  render(
    <Tabs defaultValue="one">
      <TabsList variant={variant}>
        <TabsTrigger value="one" variant={variant}>
          One
        </TabsTrigger>
        <TabsTrigger value="two" variant={variant}>
          Two
        </TabsTrigger>
      </TabsList>
    </Tabs>,
  );

describe('Tabs', () => {
  it('lets a dialog provide tabpanel spacing while preserving the default', () => {
    const panel = (flush: boolean) => (
      <Tabs defaultValue="files">
        <TabsContent value="files" flush={flush}>
          Files
        </TabsContent>
      </Tabs>
    );
    const { rerender } = render(panel(false));
    expect(screen.getByRole('tabpanel')).toHaveClass('mt-2', 'p-6');
    rerender(panel(true));
    expect(screen.getByRole('tabpanel')).not.toHaveClass('p-6');
  });

  it('keeps the filled selection by default', () => {
    renderTabs();

    const selected = screen.getByRole('tab', { name: 'One' });
    expect(selected).toHaveAttribute('data-variant', 'default');
    expect(selected).toHaveClass(
      'data-[state=active]:bg-surface-primary',
      'min-w-theme-tab',
      'min-h-theme-target',
    );
    expect(screen.getByRole('tablist')).toHaveClass('bg-surface-primary');
  });

  it('marks the underline selection with the brand color and a bar, flush left', () => {
    renderTabs('underline');

    const selected = screen.getByRole('tab', { name: 'One' });
    expect(selected).toHaveAttribute('data-variant', 'underline');
    expect(selected).toHaveAttribute('data-state', 'active');
    expect(selected).toHaveClass(
      'data-[state=active]:text-surface-submit',
      'data-[state=active]:border-current',
      'border-b-2',
      'px-0',
    );
    expect(selected).not.toHaveClass('min-w-theme-tab', 'data-[state=active]:bg-surface-primary');
    expect(screen.getByRole('tablist')).not.toHaveClass('bg-surface-primary');
  });
});
