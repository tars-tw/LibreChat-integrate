import { useMemo, useState } from 'react';
import { Globe, Plus, Search } from 'lucide-react';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsWebsiteSource } from 'librechat-data-provider';
import {
  boundIds,
  boundNames,
  errorMessage,
  filterWebsites,
  knowledgeBasePickerOptions,
} from './helpers';
import { useTarsWebsitesQuery, useDeleteTarsWebsiteSourceMutation } from '~/data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import ChunkList from '../Knowledge/Detail/ChunkList';
import SourceLoadFailed from '../Sources/LoadFailed';
import WebsiteDetails from './Details';
import { useLocalize } from '~/hooks';
import UnbindWarning from './Unbind';
import WebsiteTable from './Table';
import WebsiteModal from './Modal';

/**
 * The shared Dropdown treats an empty value as "nothing selected" and renders
 * a blank trigger, so the catch-all option needs a value of its own.
 */
const ALL_KNOWLEDGE_BASES = '__all__';

/**
 * Website administration (資料源管理 → 外部網站): every crawled site across all
 * knowledge bases, and the one place to import a new one.
 */
export default function WebsiteManager() {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();

  const websitesQuery = useTarsWebsitesQuery();

  const websites = useMemo(() => websitesQuery.data?.websites ?? [], [websitesQuery.data]);
  const knowledgeBases = useMemo(
    () => websitesQuery.data?.knowledgeBases ?? [],
    [websitesQuery.data],
  );

  const [search, setSearch] = useState('');
  const [knowledgeBaseId, setKnowledgeBaseId] = useState<string>(ALL_KNOWLEDGE_BASES);
  /** `undefined` = closed, `null` = import, a row = edit. */
  const [editing, setEditing] = useState<TTarsWebsiteSource | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<TTarsWebsiteSource | null>(null);
  const [details, setDetails] = useState<TTarsWebsiteSource | null>(null);
  const [chunksOf, setChunksOf] = useState<TTarsWebsiteSource | null>(null);

  const filtered = useMemo(
    () =>
      filterWebsites(
        websites,
        search,
        knowledgeBaseId === ALL_KNOWLEDGE_BASES ? '' : knowledgeBaseId,
      ),
    [websites, search, knowledgeBaseId],
  );

  const deleteMutation = useDeleteTarsWebsiteSourceMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_web_deleted'), status: 'success' });
      setDeleting(null);
    },
    /** Closed on failure too: a multi-base delete may have unbound some bases
     *  already, so a retry must start from the refetched row. */
    onError: (error) => {
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_web_delete_failed'),
        status: 'error',
      });
      setDeleting(null);
    },
  });

  const chunksKnowledgeBaseId = chunksOf != null ? boundIds(chunksOf)[0] : undefined;

  const knowledgeBaseOptions = [
    { value: ALL_KNOWLEDGE_BASES, label: localize('com_ui_tars_web_all_knowledge_bases') },
    ...knowledgeBasePickerOptions(knowledgeBases),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-sm">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localize('com_ui_tars_web_search')}
            aria-label={localize('com_ui_tars_web_search')}
            className="pl-9"
          />
        </div>

        <Dropdown
          {...dropdownSearch}
          value={knowledgeBaseId}
          onChange={setKnowledgeBaseId}
          options={knowledgeBaseOptions}
          aria-label={localize('com_ui_tars_web_knowledge_base')}
          sizeClasses="min-w-[12rem]"
        />

        <Button variant="submit" onClick={() => setEditing(null)} className="gap-1.5">
          <Plus className="size-4" aria-hidden />
          {localize('com_ui_tars_web_new')}
        </Button>
      </div>

      {websitesQuery.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!websitesQuery.isLoading && websitesQuery.isError && (
        <SourceLoadFailed
          error={websitesQuery.error}
          onRetry={() => void websitesQuery.refetch()}
        />
      )}

      {!websitesQuery.isLoading && !websitesQuery.isError && filtered.length === 0 && (
        <div className="text-text-secondary flex flex-col items-center gap-3 py-16 text-sm">
          <Globe className="text-text-tertiary size-10" aria-hidden />
          {localize(
            websites.length === 0 ? 'com_ui_tars_web_empty' : 'com_ui_tars_web_no_search_results',
          )}
        </div>
      )}

      {!websitesQuery.isLoading && !websitesQuery.isError && filtered.length > 0 && (
        <WebsiteTable
          websites={filtered}
          knowledgeBases={knowledgeBases}
          onEdit={setEditing}
          onDelete={setDeleting}
          onDetails={setDetails}
          onChunks={setChunksOf}
        />
      )}

      {editing !== undefined && (
        <WebsiteModal
          website={editing}
          knowledgeBases={knowledgeBases}
          onClose={() => setEditing(undefined)}
        />
      )}

      {details != null && <WebsiteDetails website={details} onClose={() => setDetails(null)} />}

      {chunksOf != null && chunksKnowledgeBaseId != null && (
        <ChunkList
          source={{
            kind: 'website',
            knowledgeBaseId: chunksKnowledgeBaseId,
            website: chunksOf,
          }}
          onClose={() => setChunksOf(null)}
        />
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_web_delete')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <div className="space-y-2">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_web_delete_confirm_named', { 0: deleting.name ?? '' })}
                </p>
                <Alert variant="warning" role="note">
                  {localize('com_ui_tars_web_delete_warning')}
                </Alert>
                {boundIds(deleting).length > 0 && (
                  <UnbindWarning
                    label={localize('com_ui_tars_web_delete_kb_relations')}
                    names={boundNames(deleting)}
                  />
                )}
              </div>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() =>
                  deleteMutation.mutate({
                    id: deleting.id,
                    knowledgeBaseIds: boundIds(deleting),
                  })
                }
                disabled={deleteMutation.isLoading}
              >
                {deleteMutation.isLoading ? <Spinner /> : localize('com_ui_delete')}
              </Button>
            }
          />
        </OGDialog>
      )}
    </div>
  );
}
