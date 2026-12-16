import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Chip, OGDialog, OGDialogTemplate } from '@librechat/client';
import { ChevronLeft, FileText, Hash, Info, Search, Sliders } from 'lucide-react';
import type {
  TTarsKnowledgeBase,
  TTarsDatasetStats,
  TTarsDatasetLimits,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import { DEFAULT_MAX_RETRIEVE } from '../helpers';
import ModelsDialog from './ModelsDialog';
import { returnPathOf } from '../links';
import { formatCount } from './helpers';
import { useLocalize } from '~/hooks';

/** Name, description and the settings that apply to the whole knowledge base. */
export default function Header({
  knowledgeBaseId,
  knowledgeBase,
  stats,
  limits,
}: {
  knowledgeBaseId: string;
  knowledgeBase: TTarsKnowledgeBase | null;
  stats: TTarsDatasetStats;
  limits: TTarsDatasetLimits;
}) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const location = useLocation();
  /** Opened from a data source page, back returns there rather than to the list. */
  const backTo = returnPathOf(location.state) ?? '/knowledge-bases';
  const [showInfo, setShowInfo] = useState(false);
  const [showModels, setShowModels] = useState(false);

  const fact = (label: string, value: string) => (
    <div>
      <p className="text-text-secondary text-xs">{label}</p>
      <p className="text-text-primary text-sm break-words">{value}</p>
    </div>
  );

  /** One setting beside the name: a label in the secondary ink, its value in the primary. */
  const meta = (icon: LucideIcon, value: string, label?: string) => {
    const Icon = icon;
    const text = label != null ? `${label} ${value}` : value;
    return (
      <Chip tone="surface" title={text}>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Icon className="text-brand-primary size-3.5 shrink-0" aria-hidden />
          {label != null && <span>{label}</span>}
          <span className="text-text-primary font-medium tabular-nums">{value}</span>
        </span>
      </Chip>
    );
  };

  const name = knowledgeBase?.name ?? '—';

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(backTo)}
            aria-label={localize('com_ui_back')}
            title={localize('com_ui_back')}
            className="shrink-0"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </Button>

          {/**
           * The name and its settings share a line while they fit; a long name keeps the
           * line to itself (truncated, full name on hover) and the settings wrap beneath it.
           */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5">
            <h1
              className="text-text-primary max-w-full min-w-0 truncate text-2xl font-semibold"
              title={name}
            >
              {name}
            </h1>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {meta(Sliders, knowledgeBase?.llm_model ?? '—')}
              {meta(
                Search,
                String(knowledgeBase?.max_retrieve_count ?? DEFAULT_MAX_RETRIEVE),
                localize('com_ui_tars_kb_max_retrieve'),
              )}
              {meta(
                FileText,
                formatCount(stats.document_count),
                localize('com_ui_tars_kb_documents'),
              )}
              {meta(Hash, formatCount(stats.total_token_count), localize('com_ui_tars_kb_tokens'))}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowInfo(true)}
            aria-label={localize('com_ui_tars_kb_ds_info')}
            title={localize('com_ui_tars_kb_ds_info')}
          >
            <Info className="size-4" aria-hidden />
          </Button>
          <Button variant="outline" onClick={() => setShowModels(true)} className="gap-1.5">
            <Sliders className="size-4" aria-hidden />
            {localize('com_ui_tars_kb_ds_models')}
          </Button>
        </div>
      </div>

      {knowledgeBase?.description != null && knowledgeBase.description !== '' && (
        <p className="text-text-secondary pl-12 text-sm break-words">{knowledgeBase.description}</p>
      )}

      {showInfo && (
        <OGDialog open={true} onOpenChange={(open) => !open && setShowInfo(false)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_kb_ds_info')}
            className="w-11/12 max-w-lg"
            showCloseButton={true}
            main={
              <div className="grid gap-3 sm:grid-cols-2">
                {fact(
                  localize('com_ui_tars_kb_embedding_model'),
                  knowledgeBase?.embedding_model ?? '—',
                )}
                {fact(localize('com_ui_tars_kb_rerank_model'), knowledgeBase?.rerank_model ?? '—')}
                {fact(localize('com_ui_tars_kb_ds_words'), formatCount(stats.total_word_count))}
                {fact(localize('com_ui_tars_kb_tokens'), formatCount(stats.total_token_count))}
                {fact(
                  localize('com_ui_tars_kb_ds_upload_ceiling'),
                  String(limits.max_upload_counts),
                )}
                {fact(
                  localize('com_ui_tars_kb_chunk_size'),
                  `≤ ${formatCount(limits.max_chunk_size)}`,
                )}
                {fact(localize('com_ui_tars_kb_overlap'), `≤ ${formatCount(limits.max_overlap)}`)}
              </div>
            }
          />
        </OGDialog>
      )}

      {showModels && (
        <ModelsDialog
          knowledgeBaseId={knowledgeBaseId}
          maxRetrieveCount={knowledgeBase?.max_retrieve_count ?? null}
          onClose={() => setShowModels(false)}
        />
      )}
    </div>
  );
}
