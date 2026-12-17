import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { StaticRefreshContext } from '../refresh';
import StaticPreview from '../Preview';

/** Only `ok` and `text()` are read; jsdom has no `Response` to build one from. */
const reply = (text: string) =>
  Promise.resolve({ ok: true, text: () => Promise.resolve(text) } as Response);

function Frame({ html, refresh = 0 }: { html: string; refresh?: number }) {
  return (
    <StaticRefreshContext.Provider value={refresh}>
      <StaticPreview html={html} />
    </StaticRefreshContext.Provider>
  );
}

describe('StaticPreview', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn(() => reply('window.shipped = true;'));
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('renders the page in an opaque-origin frame once the shipped scripts are read', async () => {
    const { container } = render(<Frame html="<h1>Hello</h1>" />);
    expect(container.querySelector('iframe')).toBeNull();

    const frame = await waitFor(() => {
      const element = container.querySelector('iframe');
      expect(element).not.toBeNull();
      return element as HTMLIFrameElement;
    });
    const sandbox = frame.getAttribute('sandbox')?.split(' ') ?? [];
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).toContain('allow-popups-to-escape-sandbox');
    expect(sandbox).not.toContain('allow-same-origin');

    const srcdoc = frame.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain('<h1>Hello</h1>');
    expect(srcdoc).toContain('window.shipped = true;');
    expect(srcdoc).not.toContain('src="https://cdn.tailwindcss.com');
  });

  it('reloads the frame when the panel is refreshed', async () => {
    const { container, rerender } = render(<Frame html="<p>a</p>" />);
    const first = await waitFor(() => {
      const element = container.querySelector('iframe');
      expect(element).not.toBeNull();
      return element;
    });

    rerender(<Frame html="<p>a</p>" refresh={1} />);
    const second = container.querySelector('iframe');
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
