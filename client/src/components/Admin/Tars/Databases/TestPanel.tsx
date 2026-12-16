import { useId, useMemo, useState } from 'react';
import { Button, FilterInput, Spinner } from '@librechat/client';
import {
  CheckCircle2,
  ChevronRight,
  Eye,
  FileCode2,
  PlugZap,
  RotateCcw,
  Table2,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Where the connection test stands, as the panel and the step-2 summary both describe it. */
export type TestState = 'unavailable' | 'missing' | 'ready' | 'testing' | 'success' | 'failed';

export interface TestResult {
  tables: string[];
  views: string[];
}

/** Results this short are read at a glance, so they get no search box. */
const SEARCH_THRESHOLD = 6;

function Placeholder({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
      <span
        className="bg-surface-secondary text-text-secondary flex size-10 items-center justify-center rounded-full"
        aria-hidden
      >
        <Icon className="size-5" />
      </span>
      <div className="text-text-secondary max-w-xs space-y-2 text-sm">{children}</div>
    </div>
  );
}

type Section = 'tables' | 'views';

const NO_SECTIONS: ReadonlySet<Section> = new Set();

/** One kind of result under a header that folds it, so the other kind is a click away. */
function NameSection({
  title,
  names,
  total,
  isView,
  open,
  onToggle,
}: {
  title: string;
  names: string[];
  /** Before the search narrowed `names`; shown beside the match count while one is active. */
  total: number;
  isView: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const localize = useLocalize();
  const listId = useId();
  const Icon = isView ? Eye : Table2;
  return (
    <section>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className="bg-surface-secondary border-border-light text-text-primary hover:bg-surface-hover focus-visible:ring-focus-control sticky top-0 z-10 flex w-full items-center gap-1.5 border-b px-3 py-1.5 text-start text-xs font-medium outline-hidden focus-visible:ring-2 focus-visible:ring-inset"
      >
        <ChevronRight
          className={cn(
            'text-text-secondary size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
            open && 'rotate-90',
          )}
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="text-text-secondary tabular-nums">
          {names.length === total ? total : `${names.length} / ${total}`}
        </span>
      </button>
      {open && (
        <div id={listId}>
          {names.length === 0 ? (
            <p className="text-text-tertiary px-3 py-2 text-xs">
              {localize('com_ui_tars_db_no_tables')}
            </p>
          ) : (
            <ul className="divide-border-light divide-y">
              {names.map((name) => (
                <li key={name} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  <Icon className="text-text-secondary size-3.5 shrink-0" aria-hidden />
                  <span className="text-text-primary min-w-0 truncate" title={name}>
                    {name}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function ResultList({ result }: { result: TestResult }) {
  const localize = useLocalize();
  const id = useId();
  const [search, setSearch] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<Section>>(NO_SECTIONS);
  const total = result.tables.length + result.views.length;

  const [tables, views] = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matches = (names: string[]) =>
      needle === '' ? names : names.filter((name) => name.toLowerCase().includes(needle));
    return [matches(result.tables), matches(result.views)];
  }, [result, search]);

  const toggle = (section: Section) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(section)) {
        next.add(section);
      }
      return next;
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {total > SEARCH_THRESHOLD && (
        <FilterInput
          inputId={`${id}-search`}
          label={localize('com_ui_tars_db_search_table')}
          value={search}
          onChange={(event) => {
            /** A search looks through both kinds, so it opens whatever was folded away. */
            setSearch(event.target.value);
            setFolded(NO_SECTIONS);
          }}
          surface="dialog"
        />
      )}
      <div className="border-border-light min-h-0 flex-1 overflow-y-auto rounded-md border max-md:max-h-64">
        <NameSection
          title={localize('com_ui_tars_db_tables')}
          names={tables}
          total={result.tables.length}
          isView={false}
          open={!folded.has('tables')}
          onToggle={() => toggle('tables')}
        />
        <NameSection
          title={localize('com_ui_tars_db_views')}
          names={views}
          total={result.views.length}
          isView={true}
          open={!folded.has('views')}
          onToggle={() => toggle('views')}
        />
      </div>
    </div>
  );
}

/**
 * The connection test beside the fields it checks: what is still missing, the attempt, and
 * what came back — every table and view on success, pwc_tars' reason on failure. A result
 * whose fields have changed since stays on screen, marked as out of date.
 */
export default function TestPanel({
  state,
  stale,
  result,
  error,
  missing,
  target,
  onTest,
}: {
  state: TestState;
  stale: boolean;
  result: TestResult | undefined;
  error: string | null;
  /** Labels of the required fields still blank, for the `missing` state. */
  missing: string[];
  /** Where the test connects, named while it runs. */
  target: string;
  onTest: () => void;
}) {
  const localize = useLocalize();
  const headingId = useId();
  const tested = state === 'success' || state === 'failed';
  const canTest = state === 'ready' || tested;

  const body = () => {
    switch (state) {
      case 'unavailable':
        return (
          <Placeholder icon={FileCode2}>
            <p>{localize('com_ui_tars_db_test_sqlite_later')}</p>
          </Placeholder>
        );
      case 'missing':
        return (
          <Placeholder icon={PlugZap}>
            <p>{localize('com_ui_tars_db_test_missing')}</p>
            <ul className="flex flex-wrap justify-center gap-1.5">
              {missing.map((label) => (
                <li
                  key={label}
                  className="bg-surface-secondary text-text-primary rounded-full px-2.5 py-0.5 text-xs"
                >
                  {label}
                </li>
              ))}
            </ul>
          </Placeholder>
        );
      case 'ready':
        return (
          <Placeholder icon={PlugZap}>
            <p>{localize('com_ui_tars_db_test_ready')}</p>
          </Placeholder>
        );
      case 'testing':
        return (
          <div
            role="status"
            className="text-text-secondary flex flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center text-sm"
          >
            <Spinner className="size-6" />
            <p className="max-w-xs break-all">
              {localize('com_ui_tars_db_test_connecting', { 0: target })}
            </p>
          </div>
        );
      case 'failed':
        return (
          <div role="alert" className="bg-status-error-subtle space-y-2 rounded-lg p-3 text-sm">
            <p className="text-status-error flex items-center gap-2 font-medium">
              <XCircle className="size-4 shrink-0" aria-hidden />
              {localize('com_ui_tars_db_test_failed')}
            </p>
            {error != null && (
              <p className="text-text-primary max-h-32 overflow-y-auto font-mono text-xs break-words whitespace-pre-wrap">
                {error}
              </p>
            )}
            <p className="text-text-secondary text-xs">
              {localize('com_ui_tars_db_test_failed_hint')}
            </p>
          </div>
        );
      case 'success':
        return result == null ? null : (
          <>
            <p
              role="status"
              className="bg-status-success-subtle text-status-success flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium"
            >
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              {localize('com_ui_tars_db_test_success', {
                0: String(result.tables.length),
                1: String(result.views.length),
              })}
            </p>
            <ResultList result={result} />
          </>
        );
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      className="border-border-light flex min-h-0 flex-col rounded-lg border max-md:min-h-64"
    >
      <header className="border-border-light flex items-center gap-2 border-b px-3 py-2">
        <PlugZap className="text-text-secondary size-4 shrink-0" aria-hidden />
        <h3
          id={headingId}
          className="text-text-primary min-w-0 flex-1 truncate text-sm font-medium"
        >
          {localize('com_ui_tars_db_test')}
        </h3>
        <Button
          variant="outline"
          size="sm"
          onClick={onTest}
          disabled={!canTest || state === 'testing'}
        >
          {tested ? (
            <RotateCcw className="size-3.5" aria-hidden />
          ) : (
            <PlugZap className="size-3.5" aria-hidden />
          )}
          {localize(tested ? 'com_ui_tars_db_retest' : 'com_ui_tars_db_test')}
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        {stale && tested && (
          <p className="bg-status-warning-subtle text-status-warning flex items-center gap-2 rounded-lg px-3 py-2 text-xs">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {localize('com_ui_tars_db_test_stale')}
          </p>
        )}
        {body()}
      </div>
    </section>
  );
}
