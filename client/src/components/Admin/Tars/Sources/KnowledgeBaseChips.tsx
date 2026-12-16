import { CircleOff } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { KnowledgeBaseLinkState, KnowledgeBaseTab } from '../Knowledge/links';
import type { GrantedKnowledgeBase } from './helpers';
import { useLocalize, useTarsAdminAccess } from '~/hooks';
import { knowledgeBasePath } from '../Knowledge/links';
import { cn } from '~/utils';

const chipClasses = 'max-w-[16rem] truncate rounded-full px-2 py-0.5 text-xs';

/**
 * The knowledge bases a data source is granted to, as a table cell.
 *
 * A connection is only useful once it is granted to a base, and that grant was
 * previously invisible until the row was opened. Every name renders — wrapping
 * onto more lines rather than collapsing into a "+N" that hides which bases a
 * source is actually granted to.
 *
 * A source is usually set up and then bound inside its knowledge base, so each known base
 * links to its page, opened on `tab`, and that page's back button returns here. A base with
 * no name (deleted, or not listed) stays plain text, as does every chip for someone without
 * 知識庫清單, whom the page would turn away.
 */
export default function KnowledgeBaseChips({
  knowledgeBases,
  tab,
  emptyLabel,
  hiddenCount = 0,
}: {
  knowledgeBases: GrantedKnowledgeBase[];
  /** The detail page's tab for this kind of source. */
  tab: KnowledgeBaseTab;
  /** What an empty cell means for this source; defaults to "not granted". */
  emptyLabel?: string;
  /** Grants to knowledge bases the viewer does not manage, which the list withholds. */
  hiddenCount?: number;
}) {
  const localize = useLocalize();
  const { pathname, search } = useLocation();
  const { hasKey } = useTarsAdminAccess();
  const canOpen = hasKey('kb.list');

  if (knowledgeBases.length === 0 && hiddenCount === 0) {
    const label = emptyLabel ?? localize('com_ui_tars_db_allowed_kbs_none');
    return (
      <span role="img" aria-label={label} title={label} className="inline-flex">
        <CircleOff className="text-text-tertiary size-3.5" aria-hidden />
      </span>
    );
  }

  const linkState: KnowledgeBaseLinkState = { from: `${pathname}${search}` };

  return (
    <span className="flex flex-wrap items-center gap-1">
      {knowledgeBases.map(({ id, name }, index) => {
        const key = `${index}-${id}`;
        if (name == null) {
          return (
            <span
              key={key}
              className={cn(chipClasses, 'bg-surface-secondary text-text-tertiary')}
              title={localize('com_ui_tars_db_allowed_kbs_unknown')}
            >
              {id}
            </span>
          );
        }
        if (!canOpen) {
          return (
            <span
              key={key}
              className={cn(chipClasses, 'bg-surface-tertiary text-text-secondary')}
              title={name}
            >
              {name}
            </span>
          );
        }
        return (
          <Link
            key={key}
            to={knowledgeBasePath(id, tab)}
            state={linkState}
            title={localize('com_ui_tars_db_allowed_kbs_open', { 0: name })}
            className={cn(
              chipClasses,
              'bg-surface-tertiary text-text-secondary hover:bg-surface-active-alt hover:text-text-primary underline-offset-2 transition-colors duration-150 hover:underline motion-reduce:transition-none',
              'focus-visible:ring-focus-control focus-visible:ring-2 focus-visible:outline-hidden',
            )}
          >
            {name}
          </Link>
        );
      })}
      {hiddenCount > 0 && (
        <span
          className="border-border-medium text-text-tertiary rounded-full border border-dashed px-2 py-0.5 text-xs"
          title={localize('com_ui_tars_db_allowed_kbs_hidden_hint', { 0: String(hiddenCount) })}
        >
          {localize('com_ui_tars_db_allowed_kbs_hidden', { 0: String(hiddenCount) })}
        </span>
      )}
    </span>
  );
}
