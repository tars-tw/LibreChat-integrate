import { useMemo, useState } from 'react';
import { dataService } from 'librechat-data-provider';
import { Download, History, ListChecks, ShieldCheck } from 'lucide-react';
import {
  Input,
  Button,
  Switch,
  Dropdown,
  EmptyState,
  TooltipAnchor,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsEdaFile,
  TTarsEdaTruth,
  TTarsEdaCorpus,
  TTarsEdaTruthView,
  TTarsEdaTruthVersion,
  TTarsEdaCorpusDocument,
} from 'librechat-data-provider';
import {
  useTarsEdaFilesQuery,
  useTarsEdaRuleQuery,
  useGetStartupConfig,
  useTarsEdaRuleMutation,
} from '~/data-provider';
import { failureMessage, formatDateTime, isJobFinished, saveBlob } from './shared';
import { PanelContent } from '~/components/ui';
import ConfirmDelete from './ConfirmDelete';
import { parsePageList } from './catalog';
import { useLocalize } from '~/hooks';
import ListSkeleton from './Skeleton';

const DEFAULT_POLL_MS = 3000;

/** The library files of one kind, as a dropdown lists them. */
const libraryOptions = (
  files: TTarsEdaFile[],
  extension: string,
): Array<{ value: string; label: string }> =>
  files
    .filter((file) => file.filename.toLowerCase().endsWith(extension))
    .map((file) => ({ value: file.id, label: file.filename }));

type Call = <TResult>(
  command: string,
  args: Record<string, unknown>,
  onSuccess?: (result: TResult) => void,
) => void;

function TruthCard({
  truth,
  ownerId,
  busy,
  call,
}: {
  truth: TTarsEdaTruth;
  ownerId: string;
  busy: boolean;
  call: Call;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [showHistory, setShowHistory] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const key = { document: truth.document, page: truth.page };
  const detail = useTarsEdaRuleQuery<TTarsEdaTruthView>(ownerId, 'truth.show', key, {
    enabled: showDetail,
  });
  const { data: history = [] } = useTarsEdaRuleQuery<TTarsEdaTruthVersion[]>(
    ownerId,
    'truth.history',
    key,
    { enabled: showHistory },
  );
  const title = localize('com_ui_tars_eda_truth_title', { name: truth.name, page: truth.page });

  const download = async (stamp?: string) => {
    try {
      const blob = await dataService.downloadTarsEdaTruthFile(
        ownerId,
        truth.document,
        truth.page,
        stamp,
      );
      saveBlob(blob, truth.file_name ?? `page${truth.page}_fixed.1`);
    } catch (failure) {
      showToast({
        message: failureMessage(failure, localize('com_ui_tars_eda_error_download')),
        status: 'error',
      });
    }
  };

  return (
    <div className="border-border-light bg-surface-secondary rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-text-primary min-w-0 text-sm font-medium break-words">{title}</p>
        <Switch
          aria-label={localize('com_ui_tars_eda_truth_use', { title })}
          checked={truth.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => call('truth.set_enabled', { ...key, enabled })}
        />
      </div>
      <p className="text-text-secondary mt-1 text-xs">
        {localize('com_ui_tars_eda_truth_summary', {
          total: truth.summary?.total ?? 0,
          structural: truth.summary?.structural ?? 0,
        })}
      </p>
      {truth.note && <p className="text-text-secondary text-xs break-words">{truth.note}</p>}
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-text-tertiary min-w-0 text-xs">
          {[truth.user_name, formatDateTime(truth.created)].filter(Boolean).join(' · ')}
        </p>
        <div className="flex shrink-0 items-center gap-0.5">
          <TooltipAnchor
            description={localize('com_ui_tars_eda_download')}
            side="top"
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={localize('com_ui_tars_eda_download')}
                onClick={() => download()}
              >
                <Download className="size-4" aria-hidden="true" />
              </Button>
            }
          />
          <TooltipAnchor
            description={localize('com_ui_tars_eda_truth_detail')}
            side="top"
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-expanded={showDetail}
                aria-label={localize('com_ui_tars_eda_truth_detail')}
                onClick={() => setShowDetail((shown) => !shown)}
              >
                <ListChecks className="size-4" aria-hidden="true" />
              </Button>
            }
          />
          {(truth.history ?? 0) > 0 && (
            <TooltipAnchor
              description={localize('com_ui_tars_eda_truth_history')}
              side="top"
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-expanded={showHistory}
                  aria-label={localize('com_ui_tars_eda_truth_history')}
                  onClick={() => setShowHistory((shown) => !shown)}
                >
                  <History className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          )}
          <ConfirmDelete
            label={localize('com_ui_tars_eda_truth_delete')}
            message={localize('com_ui_tars_eda_truth_delete_confirm', { title })}
            disabled={busy}
            onConfirm={() => call('truth.remove', key)}
          />
        </div>
      </div>
      {showDetail && (
        <div className="border-border-light mt-2 border-t pt-2">
          {detail.isLoading && (
            <p className="text-text-tertiary text-xs">{localize('com_ui_loading')}</p>
          )}
          {detail.isError && (
            <p className="text-text-warning text-xs">{localize('com_ui_tars_eda_error_load')}</p>
          )}
          {detail.data && (detail.data.findings ?? []).length === 0 && (
            <p className="text-text-tertiary text-xs">
              {localize('com_ui_tars_eda_truth_detail_none')}
            </p>
          )}
          <ul className="text-text-secondary list-disc space-y-1 pl-4 text-xs">
            {(detail.data?.findings ?? []).map((finding, index) => (
              <li key={`${index}-${finding.text}`} className="break-words">
                {finding.text}
              </li>
            ))}
          </ul>
          {(detail.data?.more ?? 0) > 0 && (
            <p className="text-text-tertiary mt-1 text-xs">
              {localize('com_ui_tars_eda_truth_more', { count: detail.data?.more ?? 0 })}
            </p>
          )}
          {detail.data?.cause_note && (
            <p className="text-text-secondary mt-1 text-xs break-words">{detail.data.cause_note}</p>
          )}
        </div>
      )}
      {showHistory && (
        <ul className="border-border-light mt-2 space-y-1 border-t pt-2">
          {history.map((version) => (
            <li key={version.stamp} className="flex items-center justify-between gap-2">
              <span className="text-text-secondary min-w-0 text-xs break-words">
                {[version.user_name, formatDateTime(version.created), version.note]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="flex shrink-0 gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => download(version.stamp)}
                >
                  {localize('com_ui_tars_eda_download')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => call('truth.restore', { ...key, stamp: version.stamp })}
                >
                  {localize('com_ui_tars_eda_truth_restore')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CorpusCard({
  document,
  busy,
  call,
}: {
  document: TTarsEdaCorpusDocument;
  busy: boolean;
  call: Call;
}) {
  const localize = useLocalize();
  const job = document.baseline_job;
  const running = job != null && !isJobFinished(job.state);

  return (
    <div className="border-border-light bg-surface-secondary rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-text-primary min-w-0 text-sm font-medium break-words">{document.name}</p>
        <div className="flex shrink-0 items-center gap-1">
          <Switch
            aria-label={localize('com_ui_tars_eda_corpus_use', { name: document.name })}
            checked={document.enabled}
            disabled={busy}
            onCheckedChange={(enabled) =>
              call('corpus.set_enabled', { document: document.document, enabled })
            }
          />
          <ConfirmDelete
            label={localize('com_ui_tars_eda_corpus_delete')}
            message={localize('com_ui_tars_eda_corpus_delete_confirm', { name: document.name })}
            disabled={busy}
            onConfirm={() => call('corpus.remove', { document: document.document })}
          />
        </div>
      </div>
      <p className="text-text-secondary mt-1 text-xs">
        {localize('com_ui_tars_eda_corpus_pages', { pages: document.pages })}
      </p>
      {running && (
        <p className="text-text-secondary text-xs" aria-live="polite">
          {localize('com_ui_tars_eda_job_progress', {
            done: job.done ?? 0,
            total: job.total ?? document.pages,
          })}
        </p>
      )}
      {job && (job.failed_pages?.length ?? 0) > 0 && (
        <p className="text-text-destructive text-xs break-words">
          {localize('com_ui_tars_eda_corpus_failed_pages', {
            pages: (job.failed_pages ?? []).join(', '),
          })}
        </p>
      )}
      <p className="text-text-tertiary mt-1 text-xs">
        {[document.accepted_by_name, formatDateTime(document.accepted_at)]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

/**
 * 驗證資料: the pages a changed setting is checked against. A corrected page is the truth
 * for its page; a whole document is the baseline the impact check compares with.
 */
export default function Validation({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const pollMs = startupConfig?.tarsEdaJobPollMs ?? DEFAULT_POLL_MS;
  const [truthFile, setTruthFile] = useState('');
  const [truthPage, setTruthPage] = useState('');
  const [preview, setPreview] = useState<TTarsEdaTruthView | null>(null);
  const [corpusFile, setCorpusFile] = useState('');
  const [corpusPages, setCorpusPages] = useState('');
  const { data: files = [] } = useTarsEdaFilesQuery(ownerId);
  const truths = useTarsEdaRuleQuery<TTarsEdaTruth[]>(ownerId, 'truth.list');
  const corpus = useTarsEdaRuleQuery<TTarsEdaCorpus>(
    ownerId,
    'corpus.list',
    {},
    {
      refetchInterval: (latest) =>
        (latest?.documents ?? []).some(
          (entry) => entry.baseline_job && !isJobFinished(entry.baseline_job.state),
        )
          ? pollMs
          : false,
    },
  );
  const { mutate, isLoading: busy } = useTarsEdaRuleMutation(ownerId);

  const truthOptions = useMemo(() => libraryOptions(files, '.1'), [files]);
  const corpusOptions = useMemo(() => libraryOptions(files, '.pdf'), [files]);

  const call: Call = (command, args, onSuccess) =>
    mutate(
      { command, args },
      {
        onSuccess: (result) => onSuccess?.(result as Parameters<NonNullable<typeof onSuccess>>[0]),
        onError: (failure) =>
          showToast({
            message: failureMessage(failure, localize('com_ui_tars_eda_error_save')),
            status: 'error',
          }),
      },
    );

  const compare = () =>
    call<TTarsEdaTruthView>(
      'truth.add_file',
      {
        file_id: truthFile,
        preview: true,
        ...(truthPage ? { page: Number(truthPage) } : {}),
      },
      setPreview,
    );

  const keep = () => {
    if (!preview) {
      return;
    }
    call(
      'truth.add_file',
      {
        file_id: truthFile,
        preview: false,
        document: preview.document,
        page: preview.page,
      },
      () => {
        setPreview(null);
        setTruthFile('');
        setTruthPage('');
        showToast({ message: localize('com_ui_tars_eda_truth_saved'), status: 'success' });
      },
    );
  };

  const addBaseline = () => {
    const pages = parsePageList(corpusPages);
    if (pages === undefined) {
      showToast({ message: localize('com_ui_tars_eda_corpus_pages_invalid'), status: 'error' });
      return;
    }
    call('corpus.add_file', { file_id: corpusFile, ...(pages ? { pages } : {}) }, () => {
      setCorpusFile('');
      setCorpusPages('');
    });
  };

  if (truths.isError || corpus.isError) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title={localize('com_ui_tars_eda_error_load_title')}
        description={localize('com_ui_tars_eda_error_load')}
        action={
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              truths.refetch();
              corpus.refetch();
            }}
          >
            {localize('com_ui_retry')}
          </Button>
        }
      />
    );
  }

  return (
    <PanelContent
      isLoading={truths.isLoading || corpus.isLoading}
      skeleton={<ListSkeleton />}
      className="px-3 pb-3"
    >
      <div className="space-y-5">
        <section aria-label={localize('com_ui_tars_eda_truths')} className="space-y-2">
          <h3 className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_eda_truths')}
          </h3>
          <p className="text-text-secondary text-xs">{localize('com_ui_tars_eda_truths_intro')}</p>
          {truthOptions.length === 0 ? (
            <p className="text-text-tertiary text-xs">
              {localize('com_ui_tars_eda_truths_no_file')}
            </p>
          ) : (
            <div className="space-y-2">
              <Dropdown
                value={truthFile}
                onChange={(value) => {
                  setTruthFile(value);
                  setPreview(null);
                }}
                options={truthOptions}
                label={truthFile ? undefined : localize('com_ui_tars_eda_truths_pick')}
                className="w-full"
                triggerClassName="w-full"
                sameWidth
                ariaLabel={localize('com_ui_tars_eda_truths_pick')}
              />
              <Input
                value={truthPage}
                inputMode="numeric"
                placeholder={localize('com_ui_tars_eda_truths_page')}
                aria-label={localize('com_ui_tars_eda_truths_page')}
                onChange={(event) => setTruthPage(event.target.value.replace(/\D/g, ''))}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full"
                disabled={!truthFile || busy}
                onClick={compare}
              >
                {localize('com_ui_tars_eda_truths_compare')}
              </Button>
            </div>
          )}
          {preview && (
            <div className="border-border-light rounded-lg border p-3">
              <p className="text-text-primary text-sm font-medium">
                {localize('com_ui_tars_eda_truth_title', {
                  name: preview.name,
                  page: preview.page,
                })}
              </p>
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_eda_truth_summary', {
                  total: preview.summary?.total ?? 0,
                  structural: preview.summary?.structural ?? 0,
                })}
              </p>
              {preview.replaces && (
                <p className="text-text-warning text-xs">
                  {localize('com_ui_tars_eda_truth_replaces', {
                    name: preview.replaces.user_name ?? '',
                  })}
                </p>
              )}
              <ul className="text-text-secondary mt-1 list-disc space-y-1 pl-4 text-xs">
                {(preview.findings ?? []).map((finding, index) => (
                  <li key={`${index}-${finding.text}`} className="break-words">
                    {finding.text}
                  </li>
                ))}
              </ul>
              {(preview.more ?? 0) > 0 && (
                <p className="text-text-tertiary text-xs">
                  {localize('com_ui_tars_eda_truth_more', { count: preview.more ?? 0 })}
                </p>
              )}
              <Button type="button" size="sm" className="mt-2" disabled={busy} onClick={keep}>
                {localize('com_ui_tars_eda_truths_keep')}
              </Button>
            </div>
          )}
          {(truths.data ?? []).map((truth) => (
            <TruthCard
              key={`${truth.document}-${truth.page}`}
              truth={truth}
              ownerId={ownerId}
              busy={busy}
              call={call}
            />
          ))}
        </section>

        <section aria-label={localize('com_ui_tars_eda_corpus')} className="space-y-2">
          <h3 className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_eda_corpus')}
          </h3>
          <p className="text-text-secondary text-xs">{localize('com_ui_tars_eda_corpus_intro')}</p>
          {corpusOptions.length === 0 ? (
            <p className="text-text-tertiary text-xs">
              {localize('com_ui_tars_eda_corpus_no_file')}
            </p>
          ) : (
            <div className="space-y-2">
              <Dropdown
                value={corpusFile}
                onChange={setCorpusFile}
                options={corpusOptions}
                label={corpusFile ? undefined : localize('com_ui_tars_eda_corpus_pick')}
                className="w-full"
                triggerClassName="w-full"
                sameWidth
                ariaLabel={localize('com_ui_tars_eda_corpus_pick')}
              />
              <Input
                value={corpusPages}
                placeholder={localize('com_ui_tars_eda_corpus_pages_hint')}
                aria-label={localize('com_ui_tars_eda_corpus_pages_hint')}
                onChange={(event) => setCorpusPages(event.target.value)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full"
                disabled={!corpusFile || busy}
                onClick={addBaseline}
              >
                {localize('com_ui_tars_eda_corpus_add')}
              </Button>
            </div>
          )}
          {(corpus.data?.documents ?? []).map((document) => (
            <CorpusCard key={document.document} document={document} busy={busy} call={call} />
          ))}
        </section>
      </div>
    </PanelContent>
  );
}
