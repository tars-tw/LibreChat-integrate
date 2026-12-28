import { useMemo, useState } from 'react';
import { FileCog, Plus, Search } from 'lucide-react';
import {
  Alert,
  Input,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TFileExtensionEntry } from 'librechat-data-provider';
import {
  useTarsFileExtensionsQuery,
  useSaveTarsFileExtensionsMutation,
  useDeleteTarsFileExtensionMutation,
} from '~/data-provider';
import { PROBLEM_LABELS, filterExtensions, getRefusedExtension, isConflict } from './helpers';
import LoadFailed from '../Notifications/LoadFailed';
import { useLocalize } from '~/hooks';
import ExtensionModal from './Modal';
import ExtensionTable from './Table';
import Hint from './Hint';

const NO_EXTENSIONS: TFileExtensionEntry[] = [];

/** The formats an admin adds on the fly, and whether each is read as text before anything else. */
export default function FileExtensionsManager() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const listQuery = useTarsFileExtensionsQuery();
  const [search, setSearch] = useState('');
  /** `undefined` = closed, `null` = add, a row = edit. */
  const [editing, setEditing] = useState<TFileExtensionEntry | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<TFileExtensionEntry | null>(null);

  const extensions = listQuery.data?.extensions ?? NO_EXTENSIONS;
  const previewTokens = listQuery.data?.previewTokens ?? 0;
  const existing = useMemo(() => new Set(extensions.map((entry) => entry.extension)), [extensions]);
  const filtered = useMemo(() => filterExtensions(extensions, search), [extensions, search]);

  const onError = (error: unknown) => {
    const refused = getRefusedExtension(error);
    /* What was refused may be out of date here: changed or removed by another admin. */
    void listQuery.refetch();
    const failure = isConflict(error)
      ? localize('com_ui_tars_extensions_conflict')
      : localize('com_ui_tars_admin_error');
    showToast({
      message: refused?.problem
        ? localize(PROBLEM_LABELS[refused.problem], { extension: refused.extension })
        : failure,
      status: 'error',
    });
  };

  const saveMutation = useSaveTarsFileExtensionsMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_extensions_saved'), status: 'success' });
      setEditing(undefined);
    },
    onError,
  });
  const deleteMutation = useDeleteTarsFileExtensionMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_extensions_deleted'), status: 'success' });
      setDeleting(null);
    },
    onError,
  });

  const toggleParse = (
    { extension, description, instructions }: TFileExtensionEntry,
    parse: boolean,
  ) => saveMutation.mutate({ rules: [{ extension, parse, description, instructions }] });
  /** The rows the save in flight is for, so the switch that was flipped can show it. */
  const savingRules = saveMutation.isLoading ? saveMutation.variables?.rules : undefined;

  return (
    <div className="space-y-4">
      <p className="text-text-secondary max-w-3xl text-sm">
        {localize('com_ui_tars_extensions_intro')}
        <span className="ms-0.5 inline-flex align-top">
          <Hint
            field={localize('com_ui_tars_extensions_library')}
            text={localize('com_ui_tars_extensions_library_help')}
          />
        </span>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-sm">
          <Search
            className="text-text-secondary pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            variant="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localize('com_ui_tars_extensions_search')}
            aria-label={localize('com_ui_tars_extensions_search')}
          />
        </div>

        {/* Held until the list is read: without it an existing rule would pass as a new one. */}
        <Button variant="submit" onClick={() => setEditing(null)} disabled={listQuery.data == null}>
          <Plus className="size-4" aria-hidden />
          {localize('com_ui_tars_extensions_add')}
        </Button>
      </div>

      {listQuery.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}

      {listQuery.isError && <LoadFailed onRetry={() => void listQuery.refetch()} />}

      {listQuery.isSuccess && filtered.length === 0 && (
        <div className="text-text-secondary flex flex-col items-center gap-3 py-16 text-sm">
          <FileCog className="text-text-tertiary size-10" aria-hidden />
          {localize(
            extensions.length === 0
              ? 'com_ui_tars_extensions_empty'
              : 'com_ui_tars_extensions_no_search_results',
          )}
        </div>
      )}

      {listQuery.isSuccess && filtered.length > 0 && (
        <ExtensionTable
          extensions={filtered}
          savingRules={savingRules}
          previewTokens={previewTokens}
          onToggleParse={toggleParse}
          onEdit={setEditing}
          onDelete={setDeleting}
        />
      )}

      {editing !== undefined && (
        <ExtensionModal
          entry={editing}
          existing={existing}
          isSaving={saveMutation.isLoading}
          previewTokens={previewTokens}
          onSave={saveMutation.mutate}
          onClose={() => setEditing(undefined)}
        />
      )}

      {deleting != null && (
        <OGDialog open={true} onOpenChange={(open) => !open && setDeleting(null)}>
          <OGDialogTemplate
            title={localize('com_ui_tars_extensions_delete_title')}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <div className="space-y-2">
                <p className="text-text-secondary text-sm">
                  {localize('com_ui_tars_extensions_delete_confirm', {
                    extension: deleting.extension,
                  })}
                </p>
                <Alert variant="warning" role="note">
                  {localize('com_ui_tars_extensions_delete_warning')}
                </Alert>
              </div>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() => deleteMutation.mutate(deleting.extension)}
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
