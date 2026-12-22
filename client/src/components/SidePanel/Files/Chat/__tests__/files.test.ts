import { FileContext, FileSources } from 'librechat-data-provider';
import type { TFile, TMessage } from 'librechat-data-provider';
import type { ChatFile } from '../files';
import { groupChatFiles, matchFiles, pickChatFiles, toChatFileRefs } from '../files';

const message = (overrides: Partial<TMessage>): TMessage =>
  ({
    messageId: 'message',
    conversationId: 'convo',
    parentMessageId: null,
    isCreatedByUser: true,
    text: '',
    ...overrides,
  }) as TMessage;

const makeFile = (overrides: Partial<TFile> = {}): TFile => ({
  user: 'user-1',
  file_id: 'file-1',
  bytes: 1024,
  embedded: false,
  filename: 'notes.txt',
  filepath: '/uploads/notes.txt',
  object: 'file',
  type: 'text/plain',
  usage: 0,
  source: FileSources.local,
  ...overrides,
});

const sent = (file: Partial<TFile>, messageId = 'message'): ChatFile => ({
  ...makeFile(file),
  messageId,
});

describe('toChatFileRefs', () => {
  it('lists what the reader uploaded and what the reply produced, newest message first', () => {
    const refs = toChatFileRefs([
      message({
        messageId: 'question',
        createdAt: '2026-12-20T01:00:00.000Z',
        files: [{ file_id: 'upload', filename: 'plan.pdf' }],
      }),
      message({
        messageId: 'answer',
        createdAt: '2026-12-20T01:01:00.000Z',
        isCreatedByUser: false,
        attachments: [
          { file_id: 'made', filename: 'summary.docx' },
        ] as unknown as TMessage['attachments'],
      }),
    ]);

    expect(refs).toEqual([
      { id: 'made', messageId: 'answer', sentAt: '2026-12-20T01:01:00.000Z' },
      { id: 'upload', messageId: 'question', sentAt: '2026-12-20T01:00:00.000Z' },
    ]);
  });

  it('lists a file sent more than once under the message that carried it last', () => {
    const files = [{ file_id: 'upload', filename: 'plan.pdf' }];

    const refs = toChatFileRefs([
      message({ messageId: 'first', files }),
      message({ messageId: 'second', files }),
    ]);

    expect(refs).toEqual([{ id: 'upload', messageId: 'second', sentAt: undefined }]);
  });

  it('lists the files of every branch, not only the one on screen', () => {
    const refs = toChatFileRefs([
      message({ messageId: 'draft', files: [{ file_id: 'old', filename: 'old.txt' }] }),
      message({ messageId: 'edited', files: [{ file_id: 'new', filename: 'new.txt' }] }),
    ]);

    expect(refs.map(({ id }) => id)).toEqual(['new', 'old']);
  });

  it('is empty for a chat that carries no file', () => {
    expect(toChatFileRefs([message({ text: 'hello' })])).toEqual([]);
  });
});

describe('pickChatFiles', () => {
  it('returns the library record of each file with where and when the chat used it', () => {
    const plan = makeFile({ file_id: 'plan', filename: 'plan.pdf' });
    const other = makeFile({ file_id: 'other', filename: 'other.pdf' });
    const refs = [{ id: 'plan', messageId: 'question', sentAt: '2026-12-20T01:00:00.000Z' }];

    expect(pickChatFiles(refs, [other, plan])).toEqual([
      { ...plan, messageId: 'question', sentAt: '2026-12-20T01:00:00.000Z' },
    ]);
  });

  it('leaves out a file the library no longer holds and keeps the chat order of the rest', () => {
    const library = ['a', 'c'].map((id) => makeFile({ file_id: id }));
    const refs = ['c', 'deleted', 'a'].map((id) => ({ id, messageId: `message-${id}` }));

    expect(pickChatFiles(refs, library).map((file) => file.file_id)).toEqual(['c', 'a']);
  });
});

describe('matchFiles', () => {
  const files = [
    makeFile({ file_id: 'a', filename: 'Budget.XLSX' }),
    makeFile({ file_id: 'b', filename: '會議記錄.txt' }),
  ];

  it('finds a name in either case', () => {
    expect(matchFiles(files, 'budget').map((file) => file.file_id)).toEqual(['a']);
    expect(matchFiles(files, '會議').map((file) => file.file_id)).toEqual(['b']);
  });

  it('returns the same list when nothing is searched', () => {
    expect(matchFiles(files, '')).toBe(files);
  });

  it('passes over a record with no name instead of failing', () => {
    const nameless = { ...makeFile({ file_id: 'c' }), filename: undefined } as unknown as TFile;

    expect(matchFiles([nameless, ...files], 'budget').map((file) => file.file_id)).toEqual(['a']);
  });
});

describe('groupChatFiles', () => {
  const uploaded = sent({ file_id: 'up', filename: 'plan.pdf' });
  const generated = sent({
    file_id: 'made',
    filename: 'plan-summary.docx',
    context: FileContext.execute_code,
  });

  it('puts uploads ahead of what the AI made, whichever came last', () => {
    expect(groupChatFiles([generated, uploaded], '')).toEqual([
      { origin: 'uploaded', files: [uploaded] },
      { origin: 'generated', files: [generated] },
    ]);
  });

  it('leaves out an origin with no match', () => {
    expect(groupChatFiles([generated, uploaded], 'summary')).toEqual([
      { origin: 'generated', files: [generated] },
    ]);
    expect(groupChatFiles([generated, uploaded], 'nothing like it')).toEqual([]);
  });
});
