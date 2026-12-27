import { useState } from 'react';
import { createStore, Provider } from 'jotai';
import { ToastProvider } from '@librechat/client';
import userEvent from '@testing-library/user-event';
import { ChatContext } from '@librechat/chat/react';
import { RecoilRoot, useSetRecoilState } from 'recoil';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import {
  Constants,
  QueryKeys,
  dataService,
  FileContext,
  FileSources,
} from 'librechat-data-provider';
import type {
  TConversation,
  TFile,
  TFileConfig,
  TMessage,
  TStartupConfig,
} from 'librechat-data-provider';
import type { ContextType } from 'react';
import type { ExtendedFile } from '~/common';
import { showIntermediateFilesAtom } from '~/store/fileLibrary';
import { showFilesDialogAtom } from '~/store/filesDialog';
import { startupConfigKey } from '~/data-provider';
import { formatListDate } from '~/utils';
import FilesPanel from '../Panel';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

const NEW_CHAT = Constants.NEW_CONVO as string;

const makeFile = (file_id: string, filename: string, overrides: Partial<TFile> = {}): TFile => ({
  user: 'user-1',
  file_id,
  bytes: 2048,
  embedded: false,
  filename,
  filepath: `/uploads/${filename}`,
  object: 'file',
  type: 'text/plain',
  usage: 1,
  source: FileSources.local,
  context: FileContext.message_attachment,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

/** What a run made; a script it left behind counts as an intermediate file, a document does not. */
const made = { context: FileContext.execute_code };
const plan = makeFile('plan', 'plan.txt');
const summary = makeFile('summary', 'summary.docx', made);
const script = makeFile('script', 'clean.py', made);
const elsewhere = makeFile('elsewhere', 'budget.txt');
const elsewhereMade = makeFile('elsewhere-made', 'budget-forecast.xlsx', made);
const library = [plan, summary, script, elsewhere, elsewhereMade];

const message = (messageId: string, overrides: Partial<TMessage>): TMessage =>
  ({
    messageId,
    conversationId: 'convo-1',
    parentMessageId: null,
    isCreatedByUser: true,
    text: messageId,
    ...overrides,
  }) as TMessage;

const messages = [
  message('question', { files: [{ file_id: 'plan', filename: 'plan.txt' }] }),
  message('answer', {
    isCreatedByUser: false,
    attachments: [
      { file_id: 'summary', filename: 'summary.docx' },
      { file_id: 'script', filename: 'clean.py' },
    ] as unknown as TMessage['attachments'],
  }),
];

const chat = (conversationId: string) =>
  ({ conversationId, endpoint: 'openAI', endpointType: 'openAI' }) as TConversation;

type Setup = {
  open?: string;
  files?: TFile[] | null;
  history?: Record<string, TMessage[]>;
};

/** The panel over real queries and stores, beside the names of the files the composer holds. */
function setup({
  open = 'convo-1',
  files = library,
  history = { 'convo-1': messages },
}: Setup = {}) {
  const atoms = createStore();
  /** The browser remembers this one, so it would carry over from the test before. */
  atoms.set(showIntermediateFilesAtom, false);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (files) {
    queryClient.setQueryData([QueryKeys.files], files);
  }
  for (const [id, thread] of Object.entries(history)) {
    queryClient.setQueryData([QueryKeys.messages, id], thread);
  }
  queryClient.setQueryData([QueryKeys.endpoints], { openAI: { order: 0 } });
  queryClient.setQueryData([QueryKeys.fileConfig], {} as TFileConfig);
  queryClient.setQueryData(startupConfigKey(false), {} as TStartupConfig);
  let openChat: (conversationId: string) => void = () => undefined;

  function App() {
    const navigate = useNavigate();
    const setChat = useSetRecoilState(store.conversationByIndex(0));
    const [attached, setAttached] = useState(new Map<string, ExtendedFile>());
    const context = { files: attached, setFiles: setAttached, conversation: chat(open) };
    openChat = (conversationId) => {
      navigate(`/c/${conversationId}`);
      setChat(chat(conversationId));
    };
    return (
      <ChatContext.Provider value={context as unknown as ContextType<typeof ChatContext>}>
        <FilesPanel />
        <output aria-label="composer">
          {[...attached.values()].map((file) => file.filename).join(', ')}
        </output>
      </ChatContext.Provider>
    );
  }

  render(
    <QueryClientProvider client={queryClient}>
      <Provider store={atoms}>
        <RecoilRoot
          initializeState={({ set }) => {
            set(store.queriesEnabled, true);
            set(store.conversationByIndex(0), chat(open));
          }}
        >
          <ToastProvider>
            <MemoryRouter initialEntries={[`/c/${open}`]}>
              <Routes>
                <Route path="/c/:conversationId" element={<App />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </RecoilRoot>
      </Provider>
    </QueryClientProvider>,
  );
  return {
    atoms,
    queryClient,
    user: userEvent.setup(),
    openChat: (conversationId: string) => act(() => openChat(conversationId)),
  };
}

/** The same, narrowed to the files of the open chat. */
async function setupChatFiles(options?: Setup) {
  const view = setup(options);
  await view.user.click(button(/^Only this chat/));
  return view;
}

const title = () => screen.getByRole('heading', { level: 2 }).textContent;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const searchBox = () => screen.getByRole('textbox', { name: 'Filter files...' });
/** The names listed, top to bottom, for either list. */
const names = () =>
  library
    .map((file) => screen.queryByText(file.filename))
    .filter((name): name is HTMLElement => name != null)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map((name) => name.textContent);

describe('the files panel on a saved chat', () => {
  it('starts from every file, with the way to the ones of the chat beside them', () => {
    setup();

    expect(title()).toBe('All files');
    expect(names()).toEqual(['plan.txt', 'summary.docx', 'budget.txt', 'budget-forecast.xlsx']);
    expect(button('Only this chat (2)')).toBeInTheDocument();
  });

  it("lists that chat's own files on request, uploads and AI-made apart", async () => {
    await setupChatFiles();

    expect(title()).toBe('Files in this chat (2)');
    expect(names()).toEqual(['plan.txt', 'summary.docx']);
    expect(button(/^Uploaded by me/)).toHaveTextContent('Uploaded by me1');
    expect(button(/^Created by AI/)).toHaveTextContent('Created by AI1');
  });

  it('dates a file by when this chat used it, not by its last use anywhere', async () => {
    const sentAt = '2026-11-05T06:00:00.000Z';
    await setupChatFiles({ history: { 'convo-1': [{ ...messages[0], createdAt: sentAt }] } });

    expect(button(/^plan\.txt/)).toHaveTextContent(`2.0 KB·${formatListDate(sentAt, 'en')}`);
  });

  it('attaches a file to the composer when its name is pressed', async () => {
    const { user } = await setupChatFiles();

    await user.click(button(/^plan\.txt/));

    expect(screen.getByRole('status', { name: 'composer' })).toHaveTextContent('plan.txt');
  });

  it('opens a picture at full size from its thumbnail, attaching nothing', async () => {
    const photo = makeFile('photo', 'photo.png', { type: 'image/png' });
    const history = {
      'convo-1': [message('question', { files: [{ file_id: 'photo', filename: 'photo.png' }] })],
    };
    const { user } = await setupChatFiles({ files: [photo], history });

    await user.click(button('View photo.png in full size'));

    expect(await screen.findByRole('dialog', { name: 'photo.png' })).toBeInTheDocument();
    expect(screen.getByLabelText('composer')).toBeEmptyDOMElement();
  });

  it('attaches nothing when the menu of a file is pressed', async () => {
    const { user } = await setupChatFiles();

    await user.click(button('Actions: plan.txt'));

    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'composer' })).toBeEmptyDOMElement();
  });

  it('switches to the files of the chat and back, keeping the way back on the same button', async () => {
    const { user } = setup();
    const toggle = button('Only this chat (2)');

    await user.click(toggle);
    expect(title()).toBe('Files in this chat (2)');
    expect(toggle).toHaveTextContent('Show all files');
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    expect(title()).toBe('All files');
    expect(names()).toEqual(['plan.txt', 'summary.docx', 'budget.txt', 'budget-forecast.xlsx']);
  });

  it('goes back to every file when the reader opens another chat', async () => {
    const { user, openChat } = await setupChatFiles({
      history: { 'convo-1': messages, 'convo-2': [] },
    });

    openChat('convo-2');
    expect(title()).toBe('All files');

    await user.click(button('Only this chat (0)'));
    expect(title()).toBe('Files in this chat');
    expect(screen.getByText('No files in this chat')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(button('Show all files')).toBeInTheDocument();
  });

  it('drops a file from the list when the library no longer holds it', async () => {
    const { queryClient } = await setupChatFiles();

    queryClient.setQueryData([QueryKeys.files], [summary]);

    await waitFor(() => expect(names()).toEqual(['summary.docx']));
    expect(title()).toBe('Files in this chat (1)');
  });

  it('opens the file manager', async () => {
    const { user, atoms } = setup();

    await user.click(button('Manage Files'));

    expect(atoms.get(showFilesDialogAtom)).toBe(true);
  });
});

describe('searching the files of a chat', () => {
  it('narrows the list by name', async () => {
    const { user } = await setupChatFiles();

    await user.type(searchBox(), 'SUM');

    expect(names()).toEqual(['summary.docx']);
  });

  it('points to the matches among every file, and shows all of them with the search kept', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('tab', { name: 'Uploaded by me' }));
    await user.click(button('Only this chat (2)'));

    await user.type(searchBox(), 'budget');
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('No results.');
    await user.click(button('See 2 in all files'));

    expect(title()).toBe('All files');
    expect(searchBox()).toHaveValue('budget');
    expect(names()).toEqual(['budget.txt', 'budget-forecast.xlsx']);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    expect(button('Only this chat (2)')).toHaveFocus();
  });

  it('offers nothing more when no file anywhere matches', async () => {
    const { user } = await setupChatFiles();

    await user.type(searchBox(), 'no such file');

    expect(screen.getByText('No results.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /in all files/ })).not.toBeInTheDocument();
  });
});

describe('the scripts and data an AI run leaves behind', () => {
  it('counts the hidden ones of this chat and shows them on request', async () => {
    const { user } = await setupChatFiles();
    expect(screen.getByText('1 intermediate files hidden')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Show code and intermediate files' }));

    expect(names()).toEqual(['plan.txt', 'summary.docx', 'clean.py']);
    expect(title()).toBe('Files in this chat (3)');
  });

  it('says nothing about them on a chat that has none', async () => {
    await setupChatFiles({ history: { 'convo-1': [messages[0]] } });

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});

describe('the files panel on a new chat', () => {
  it('goes back to the first page when a search narrows a later one', async () => {
    const pages = Array.from({ length: 25 }, (_, index) =>
      makeFile(`page-${index}`, `page-${index}.txt`),
    );
    const { user } = setup({
      open: NEW_CHAT,
      files: [...pages, elsewhere],
      history: {},
    });
    await user.click(button('Next'));
    await user.click(button('Next'));
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(names()).toEqual(['budget.txt']);

    await user.type(searchBox(), 'page-1');

    expect(await screen.findByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('page-1.txt')).toBeInTheDocument();
  });

  it('lists every file by origin, with no chat to switch to', async () => {
    const { user } = setup({ open: NEW_CHAT, history: {} });

    expect(title()).toBe('All files');
    expect(names()).toEqual(['plan.txt', 'summary.docx', 'budget.txt', 'budget-forecast.xlsx']);
    expect(screen.queryByRole('button', { name: /Only this chat/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Created by AI' }));
    expect(names()).toEqual(['summary.docx', 'budget-forecast.xlsx']);

    await user.click(screen.getByRole('switch', { name: 'Show code and intermediate files' }));
    expect(names()).toEqual(['summary.docx', 'clean.py', 'budget-forecast.xlsx']);
  });
});

describe('while something is missing', () => {
  it('waits for the library before listing or counting anything', async () => {
    let finish: (files: TFile[]) => void = () => undefined;
    jest.spyOn(dataService, 'getFiles').mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { user } = setup({ files: null });

    expect(await screen.findByText('Loading...')).toBeInTheDocument();
    expect(title()).toBe('All files');
    await user.click(button('Only this chat'));
    expect(title()).toBe('Files in this chat');
    expect(screen.queryByText('No files in this chat')).not.toBeInTheDocument();

    finish(library);
    expect(
      await screen.findByRole('heading', { name: 'Files in this chat (2)' }),
    ).toBeInTheDocument();
  });

  it('waits for the messages of the chat instead of calling it empty', async () => {
    const { queryClient } = await setupChatFiles({ history: {} });
    expect(await screen.findByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('No files in this chat')).not.toBeInTheDocument();

    queryClient.setQueryData([QueryKeys.messages, 'convo-1'], messages);

    await waitFor(() => expect(names()).toEqual(['plan.txt', 'summary.docx']));
  });

  it('says the library could not be loaded and loads it on request', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const getFiles = jest
      .spyOn(dataService, 'getFiles')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(library);
    const { user } = setup({ files: null });

    expect(await screen.findByText('Your files could not be loaded.')).toBeInTheDocument();
    await user.click(button('Retry'));

    await waitFor(() =>
      expect(names()).toEqual(['plan.txt', 'summary.docx', 'budget.txt', 'budget-forecast.xlsx']),
    );
    expect(getFiles).toHaveBeenCalledTimes(2);
  });

  it('says a chat could not be read, and still offers every file', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { user, queryClient } = await setupChatFiles({ history: {} });

    await queryClient
      .fetchQuery([QueryKeys.messages, 'convo-1'], () => Promise.reject(new Error('offline')))
      .catch(() => undefined);

    expect(
      await screen.findByText('The files in this chat could not be loaded.'),
    ).toBeInTheDocument();
    await user.click(button('Show all files'));
    expect(within(screen.getByRole('table')).getByText('budget.txt')).toBeInTheDocument();
  });
});
