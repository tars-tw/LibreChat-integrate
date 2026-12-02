import { useEffect, useState } from 'react';
import {
  Button,
  Dropdown,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import {
  useTarsKnowledgeBaseModelBindingsQuery,
  useUpdateTarsKnowledgeBaseModelBindingsMutation,
  useUpdateTarsKnowledgeBaseMutation,
} from '~/data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { DEFAULT_MAX_RETRIEVE } from '../helpers';
import { useLocalize } from '~/hooks';

const RETRIEVE_MIN = 1;
const RETRIEVE_MAX = 100;

/**
 * The retrieval settings of one knowledge base: which models answer with it,
 * and how many chunks it retrieves.
 *
 * The embedding model is read-only — the stored vectors were built with it, so
 * swapping it would orphan every chunk.
 */
export default function ModelsDialog({
  knowledgeBaseId,
  maxRetrieveCount,
  onClose,
}: {
  knowledgeBaseId: string;
  maxRetrieveCount: number | null;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();

  const bindingsQuery = useTarsKnowledgeBaseModelBindingsQuery(knowledgeBaseId);
  const [llmId, setLlmId] = useState('');
  const [rerankId, setRerankId] = useState('');
  const [retrieveCount, setRetrieveCount] = useState(
    String(maxRetrieveCount ?? DEFAULT_MAX_RETRIEVE),
  );

  useEffect(() => {
    const data = bindingsQuery.data;
    if (data == null) {
      return;
    }
    setLlmId((prev) => (prev !== '' ? prev : (data.llm.selected_id ?? '')));
    setRerankId((prev) => (prev !== '' ? prev : (data.rerank.selected_id ?? '')));
  }, [bindingsQuery.data]);

  const onError = () =>
    showToast({ message: localize('com_ui_tars_kb_save_failed'), status: 'error' });

  /**
   * The models and the retrieve count live on two different pwc_tars
   * endpoints, so saving fans out and only reports success once both settle.
   */
  const bindingsMutation = useUpdateTarsKnowledgeBaseModelBindingsMutation({ onError });
  const knowledgeBaseMutation = useUpdateTarsKnowledgeBaseMutation({ onError });

  const parsedCount = Number(retrieveCount);
  const retrieveInvalid =
    !Number.isInteger(parsedCount) || parsedCount < RETRIEVE_MIN || parsedCount > RETRIEVE_MAX;
  const isSaving = bindingsMutation.isLoading || knowledgeBaseMutation.isLoading;

  const save = async () => {
    try {
      await bindingsMutation.mutateAsync({
        id: knowledgeBaseId,
        data: {
          ...(llmId !== '' ? { llmModelId: llmId } : {}),
          ...(rerankId !== '' ? { rerankModelId: rerankId } : {}),
        },
      });
      /** Skipped when unchanged, so an untouched count costs no request. */
      if (parsedCount !== (maxRetrieveCount ?? DEFAULT_MAX_RETRIEVE)) {
        await knowledgeBaseMutation.mutateAsync({
          id: knowledgeBaseId,
          data: { new_max_retrieve_count: parsedCount },
        });
      }
      showToast({ message: localize('com_ui_tars_kb_saved'), status: 'success' });
      onClose();
    } catch {
      /** Both mutations already surfaced the failure through `onError`. */
    }
  };

  const embeddingName =
    bindingsQuery.data?.embedding.options.find(
      (option) => option.id === bindingsQuery.data?.embedding.selected_id,
    )?.name ??
    bindingsQuery.data?.embedding.selected_id ??
    '—';

  const picker = (
    id: string,
    label: string,
    value: string,
    onChange: (next: string) => void,
    options: { id: string; name: string; note?: string }[],
  ) => (
    <div className="space-y-1.5">
      <Label id={`${id}-label`}>{label}</Label>
      {!bindingsQuery.isFetching && options.length === 0 ? (
        <p className="border-border-light text-text-secondary flex h-10 items-center rounded-md border px-3 text-sm">
          {localize('com_ui_tars_kb_no_models')}
        </p>
      ) : (
        <Dropdown
          {...dropdownSearch}
          value={value}
          onChange={onChange}
          options={options.map((option) => ({
            value: option.id,
            label: option.note != null ? `${option.name} (${option.note})` : option.name,
          }))}
          aria-labelledby={`${id}-label`}
          disabled={bindingsQuery.isFetching}
          variant="field"
          className="w-full"
        />
      )}
    </div>
  );

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_ds_models')}
        /* Overflow stays visible so a list can drop below this short dialog instead of being
           clipped by its scroll box; a screen too short for the dialog scrolls it again. */
        className="w-11/12 overflow-visible md:max-w-2xl [@media(max-height:840px)]:overflow-y-auto"
        showCloseButton={true}
        mainClassName="min-w-0"
        main={
          <div className="min-w-0 space-y-4">
            {bindingsQuery.isLoading ? (
              <div className="flex h-32 items-center justify-center">
                <Spinner />
              </div>
            ) : (
              <>
                {picker(
                  'tars-kb-bind-llm',
                  localize('com_ui_tars_kb_llm_model'),
                  llmId,
                  setLlmId,
                  bindingsQuery.data?.llm.options ?? [],
                )}
                {picker(
                  'tars-kb-bind-rerank',
                  localize('com_ui_tars_kb_rerank_model'),
                  rerankId,
                  setRerankId,
                  bindingsQuery.data?.rerank.options ?? [],
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="tars-kb-retrieve-count">
                    {localize('com_ui_tars_kb_max_retrieve')}
                  </Label>
                  <Input
                    id="tars-kb-retrieve-count"
                    type="number"
                    min={RETRIEVE_MIN}
                    max={RETRIEVE_MAX}
                    value={retrieveCount}
                    onChange={(event) => setRetrieveCount(event.target.value)}
                  />
                  {retrieveInvalid ? (
                    <p className="text-pwc-danger text-xs">
                      {localize('com_ui_tars_kb_max_retrieve_invalid', {
                        0: String(RETRIEVE_MIN),
                        1: String(RETRIEVE_MAX),
                      })}
                    </p>
                  ) : (
                    <p className="text-text-secondary text-xs">
                      {localize('com_ui_tars_kb_max_retrieve_hint')}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label>{localize('com_ui_tars_kb_embedding_model')}</Label>
                  <p className="border-border-light text-text-secondary flex h-10 items-center rounded-md border px-3 text-sm">
                    {embeddingName}
                  </p>
                  <p className="text-text-secondary text-xs">
                    {localize('com_ui_tars_kb_batch_embedding_note')}
                  </p>
                </div>
              </>
            )}
          </div>
        }
        buttons={
          <Button
            variant="submit"
            disabled={isSaving || bindingsQuery.isLoading || retrieveInvalid}
            onClick={() => void save()}
          >
            {isSaving ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
