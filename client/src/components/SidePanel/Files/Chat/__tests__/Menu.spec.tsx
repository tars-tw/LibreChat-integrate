import { RecoilRoot } from 'recoil';
import { flushSync } from 'react-dom';
import { createStore, Provider } from 'jotai';
import userEvent from '@testing-library/user-event';
import * as RadixToast from '@radix-ui/react-toast';
import { render, screen, waitFor } from '@testing-library/react';
import { Toast, ToastProvider, ToastViewport } from '@librechat/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, FileContext, FileSources, QueryKeys } from 'librechat-data-provider';
import type { TUser } from 'librechat-data-provider';
import type { AxiosResponse } from 'axios';
import type { ChatFile } from '../files';
import FileMenu from '../Menu';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

const makeFile = (overrides: Partial<ChatFile> = {}): ChatFile => ({
  user: 'user-1',
  file_id: 'file-1',
  bytes: 12,
  embedded: false,
  filename: 'notes.txt',
  filepath: '/uploads/notes.txt',
  object: 'file',
  type: 'text/plain',
  usage: 0,
  source: FileSources.local,
  messageId: 'message-1',
  ...overrides,
});

const image = makeFile({
  filename: 'floor-plan.png',
  filepath: '/images/user-1/floor-plan.png',
  type: 'image/png',
});

function setup(file: ChatFile) {
  const onVisit = jest.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData([QueryKeys.files], [file]);
  render(
    <QueryClientProvider client={queryClient}>
      <Provider store={createStore()}>
        <RecoilRoot initializeState={({ set }) => set(store.user, { id: 'user-1' } as TUser)}>
          <RadixToast.Provider>
            <ToastProvider>
              <FileMenu file={file} onVisit={onVisit} />
              <Toast />
              <ToastViewport />
            </ToastProvider>
          </RadixToast.Provider>
        </RecoilRoot>
      </Provider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const trigger = () => screen.getByRole('button', { name: `Actions: ${file.filename}` });
  const pick = async (name: string) => {
    await user.click(trigger());
    await user.click(await screen.findByRole('menuitem', { name }));
  };
  return { user, onVisit, trigger, pick };
}

const { createObjectURL, revokeObjectURL } = URL;
const { fetch } = globalThis;
const { text } = Blob.prototype;

/** jsdom's Blob has no `text()`, which the preview reads a text file with. */
function readText(this: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(this);
  });
}

/** What the browser was told to save, as `[address, file name]`. */
let saved: Array<[string, string]> = [];

beforeEach(() => {
  saved = [];
  Blob.prototype.text = readText;
  globalThis.fetch = jest.fn().mockResolvedValue({ headers: new Map([['Content-Length', '12']]) });
  /** No layout here, and a menu hands focus back only to a button it can see. */
  jest
    .spyOn(Element.prototype, 'getClientRects')
    .mockReturnValue([new DOMRect(0, 0, 32, 32)] as unknown as DOMRectList);
  /** A download reports that its file is listed already. */
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  URL.createObjectURL = jest.fn(() => 'blob:file');
  URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push([this.getAttribute('href') ?? '', this.download]);
  });
});

afterEach(() => {
  Blob.prototype.text = text;
  globalThis.fetch = fetch;
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

const fileReply = (file: ChatFile, body: string) =>
  ({
    data: new Blob([body], { type: file.type }),
    headers: { 'x-file-metadata': encodeURIComponent(JSON.stringify(file)) },
  }) as unknown as AxiosResponse;

describe('the menu of a file in this chat', () => {
  it.each<[string, Partial<ChatFile>, string[]]>([
    ['a stored text file', {}, ['Preview', 'Download', 'Go to message']],
    ['a stored image', image, ['Preview', 'Download', 'Go to message']],
    [
      'a stored file with no preview',
      { filename: 'backup.zip', type: 'application/zip' },
      ['Download', 'Go to message'],
    ],
    [
      'a recording with a transcript',
      { filename: 'interview.m4a', type: 'audio/mp4', llmDeliveryPath: 'text' },
      ['Preview', 'Download', 'Go to message'],
    ],
    [
      "a file still in the code tool's sandbox",
      {
        filename: 'result.csv',
        type: 'text/csv',
        source: FileSources.execute_code,
        context: FileContext.execute_code,
        filepath: '/api/files/code/download/session/result.csv',
      },
      ['Download', 'Go to message'],
    ],
    [
      'a file kept by the provider',
      { filename: 'report.pdf', type: 'application/pdf', source: FileSources.openai },
      ['Go to message'],
    ],
  ])('offers %s only what works for it', async (_kind, overrides, labels) => {
    const { user, trigger } = setup(makeFile(overrides));

    await user.click(trigger());

    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(labels);
  });

  it('goes to the message the file was sent in', async () => {
    const { pick, onVisit } = setup(makeFile({ messageId: 'message-7' }));

    await pick('Go to message');

    expect(onVisit).toHaveBeenCalledTimes(1);
    expect(onVisit).toHaveBeenCalledWith('message-7');
  });

  it('downloads the file under its own name', async () => {
    const file = makeFile();
    const download = jest
      .spyOn(dataService, 'getFileDownload')
      .mockResolvedValue(fileReply(file, 'hello'));
    const { pick } = setup(file);

    await pick('Download');

    await waitFor(() => expect(saved).toEqual([['blob:file', 'notes.txt']]));
    expect(download).toHaveBeenCalledWith('user-1', 'file-1');
  });

  it('says so when a download fails, and lets the reader try again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const file = makeFile();
    const download = jest
      .spyOn(dataService, 'getFileDownload')
      .mockRejectedValueOnce(new Error('gone'))
      .mockResolvedValueOnce(fileReply(file, 'hello'));
    const { pick } = setup(file);

    await pick('Download');
    expect(await screen.findByText(/^Error downloading file/)).toBeInTheDocument();
    expect(saved).toEqual([]);

    await pick('Download');
    await waitFor(() => expect(saved).toEqual([['blob:file', 'notes.txt']]));
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('does not start a second download while the first is running', async () => {
    const file = makeFile();
    let finish: (reply: AxiosResponse) => void = () => undefined;
    const download = jest.spyOn(dataService, 'getFileDownload').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { user, pick, trigger } = setup(file);

    await pick('Download');
    await user.click(trigger());
    expect(await screen.findByRole('menuitem', { name: 'Download' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    finish(fileReply(file, 'hello'));
    await waitFor(() =>
      expect(screen.getByRole('menuitem', { name: 'Download' })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    );
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('previews the content of a text file and returns focus to the menu button', async () => {
    const file = makeFile();
    jest.spyOn(dataService, 'getFileDownload').mockResolvedValue(fileReply(file, 'line one'));
    const { user, pick, trigger } = setup(file);

    await pick('Preview');
    expect(await screen.findByRole('dialog', { name: /notes\.txt/ })).toBeInTheDocument();
    expect(await screen.findByText('line one')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('previews an image at full size and returns focus to the menu button', async () => {
    const { user, pick, trigger } = setup(image);

    await pick('Preview');
    await screen.findByRole('dialog');
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      expect.stringContaining('/images/user-1/floor-plan.png'),
    );

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('is still in the page when its Escape reaches the drawer, which would close otherwise', async () => {
    const { user, trigger } = setup(makeFile());
    await user.click(trigger());
    await screen.findByRole('menu');
    let menuAtDrawer: Element | null = null;
    /** A browser lets React draw between two listeners of one key press; here it is asked to. */
    const drawer = () => {
      flushSync(() => undefined);
      menuAtDrawer = document.querySelector('[role="menu"]:not([hidden])');
    };
    document.addEventListener('keydown', drawer);

    await user.keyboard('{Escape}');
    document.removeEventListener('keydown', drawer);

    expect(menuAtDrawer).not.toBeNull();
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });
});
