import { parseTarsSourceFileUrl, hasValidTarsSourceSignature } from './link';
import { tarsKnowledgeFileSources } from './plugin';

const ref = (documentId: string, sourcePath: string, knowledgeBaseId = 'kb-1') => ({
  document_id: documentId,
  knowledge_base_id: knowledgeBaseId,
  source_path: sourcePath,
});

describe('tarsKnowledgeFileSources', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'plugin-source-secret';
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
  });

  it('signs a relay link for each file, keyed by the name at the end of its path', () => {
    const sources = tarsKnowledgeFileSources(
      { knowledge_files: [ref('doc-1', 'share/規格/a.pdf'), ref('doc-2', '\\share\\b.docx')] },
      'agent_1',
    );
    expect(sources.map((source) => source.filename)).toEqual(['a.pdf', 'b.docx']);
    const parsed = parseTarsSourceFileUrl(sources[0].url);
    expect(parsed).toEqual({ scope: 'agent_1', knowledgeBaseId: 'kb-1', documentId: 'doc-1' });
    const signature = new URL(sources[0].url ?? '', 'http://x').searchParams.get('sig');
    expect(hasValidTarsSourceSignature(parsed!, signature ?? undefined)).toBe(true);
  });

  it('links no file whose name two documents share, but keeps a repeated one', () => {
    const sources = tarsKnowledgeFileSources(
      {
        knowledge_files: [
          ref('doc-1', 'a/same.pdf'),
          ref('doc-2', 'b/same.pdf'),
          ref('doc-3', 'c/once.pdf'),
          ref('doc-3', 'c/once.pdf'),
        ],
      },
      '_chat',
    );
    expect(sources.map((source) => source.filename)).toEqual(['once.pdf']);
  });

  it('skips malformed entries and ids that cannot sit in a link', () => {
    const sources = tarsKnowledgeFileSources(
      {
        knowledge_files: [
          { document_id: 'doc-1', source_path: 'a.pdf' },
          'a.pdf',
          ref('../doc', 'b.pdf'),
          ref('doc-4', 'c.pdf'),
        ],
      },
      '_chat',
    );
    expect(sources.map((source) => source.filename)).toEqual(['c.pdf']);
  });

  it('names nothing without the artifact, a scope or a signing secret', () => {
    const artifacts = { knowledge_files: [ref('doc-1', 'a.pdf')] };
    expect(tarsKnowledgeFileSources({}, '_chat')).toEqual([]);
    expect(tarsKnowledgeFileSources(undefined, '_chat')).toEqual([]);
    expect(tarsKnowledgeFileSources(artifacts, '')).toEqual([]);
    delete process.env.JWT_SECRET;
    expect(tarsKnowledgeFileSources(artifacts, '_chat')).toEqual([]);
  });
});
