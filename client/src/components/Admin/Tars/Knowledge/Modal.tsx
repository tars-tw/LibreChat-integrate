import { useCallback, useEffect, useMemo, useState } from 'react';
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
import type {
  TTarsKnowledgeBase,
  TTarsKnowledgeBaseUser,
  TTarsKnowledgeBaseGroup,
} from 'librechat-data-provider';
import type { ChatListStatus } from './Permissions';
import type { DownloadValue } from './Download';
import type { PrincipalLists } from './helpers';
import {
  useTarsModelOptionsQuery,
  useUploadTarsSeedFileMutation,
  useUpdateTarsKnowledgeBaseMutation,
  useUploadTarsKnowledgeBaseMutation,
  useTarsKnowledgeBaseChatAssigneesQuery,
  useTarsKnowledgeBaseDownloadSettingsQuery,
  useSaveTarsKnowledgeBaseChatPermissionsMutation,
  useSaveTarsKnowledgeBaseDownloadPermissionsMutation,
} from '~/data-provider';
import {
  listsOf,
  listSize,
  sameLists,
  EMPTY_LISTS,
  toPrincipals,
  relayedError,
  withAssigned,
  relayedStatus,
  userPickerOptions,
  groupPickerOptions,
  DEFAULT_MAX_RETRIEVE,
} from './helpers';
import {
  UPLOAD_ACCEPT,
  uploadEntryOf,
  unsupportedFiles,
  UPLOAD_TYPES_LABEL,
  documentUploadForm,
} from './Detail/helpers';
import {
  downloadValueOf,
  downloadPrincipalsOf,
  isDownloadValueChanged,
  isDownloadValueComplete,
} from './Download';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import KnowledgePermissions from './Permissions';
import { useLocalize } from '~/hooks';

const NAME_MIN = 2;
const NAME_MAX = 40;
const RETRIEVE_MIN = 1;
const RETRIEVE_MAX = 100;

/** `lists` plus whoever `added` names that it does not hold yet. */
const withAdded = (lists: PrincipalLists, added: PrincipalLists): PrincipalLists => ({
  users: [...lists.users, ...added.users.filter((id) => !lists.users.includes(id))],
  groups: [...lists.groups, ...added.groups.filter((id) => !lists.groups.includes(id))],
});

/** A knowledge base with no download setting of its own follows the agent's switch. */
const INHERIT_DOWNLOAD: DownloadValue = downloadValueOf('inherit');

interface FormState {
  name: string;
  description: string;
  tags: string;
  maxRetrieveCount: string;
  llmModel: string;
  embeddingModel: string;
  rerankModel: string;
}

const emptyForm: FormState = {
  name: '',
  description: '',
  tags: '',
  maxRetrieveCount: String(DEFAULT_MAX_RETRIEVE),
  llmModel: '',
  embeddingModel: '',
  rerankModel: '',
};

/**
 * Create or edit a knowledge base.
 *
 * Creating goes through pwc_tars' multipart `create_knowledge_base_with_file`
 * because that is the only endpoint that also writes the `sys_rag_model` row a
 * base needs before it can answer anything. The seed file is not sent with it:
 * that endpoint indexes only plain text. It is uploaded once the base exists,
 * the way the documents tab uploads, and pwc_tars processes it in the background.
 *
 * Editing is a different, narrower endpoint, so the model pickers are shown
 * only when creating — an existing base rebinds its models from the batch
 * dialog, which is what pwc_tars' own page does.
 *
 * The chat list (`km_permission`) has its own endpoint, saved after the base:
 * a new base only has an id once pwc_tars has created it.
 */
export default function KnowledgeModal({
  knowledgeBase,
  users,
  groups,
  canManageAccess,
  onClose,
}: {
  /** `null` opens the create form. */
  knowledgeBase: TTarsKnowledgeBase | null;
  users: TTarsKnowledgeBaseUser[];
  groups: TTarsKnowledgeBaseGroup[];
  /**
   * Only admins see and send the management list, as on pwc_tars's own page; the
   * proxy refuses it from anyone else. The knowledge base's managers still set
   * the chat list.
   */
  canManageAccess: boolean;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();
  const isEdit = knowledgeBase != null;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [manage, setManage] = useState<PrincipalLists>(EMPTY_LISTS);
  const [chat, setChat] = useState<PrincipalLists>(EMPTY_LISTS);
  /** Newly added managers waiting for the chat list to load, so they join it once it does. */
  const [pendingChatAdds, setPendingChatAdds] = useState<PrincipalLists>(EMPTY_LISTS);
  /** The chat list as loaded; `null` until it is, so a save never overwrites an unread list. */
  const [chatLoaded, setChatLoaded] = useState<PrincipalLists | null>(isEdit ? null : EMPTY_LISTS);

  const chatQuery = useTarsKnowledgeBaseChatAssigneesQuery(knowledgeBase?.id ?? null);

  const [download, setDownload] = useState<DownloadValue>(INHERIT_DOWNLOAD);
  /** The download setting as loaded; `null` until it is, so a save never overwrites it unread. */
  const [downloadLoaded, setDownloadLoaded] = useState<DownloadValue | null>(
    isEdit ? null : INHERIT_DOWNLOAD,
  );
  const downloadQuery = useTarsKnowledgeBaseDownloadSettingsQuery(knowledgeBase?.id ?? null);
  const storedDownload = useMemo(
    () => downloadQuery.data?.find((setting) => setting.target_type === 'knowledge_base'),
    [downloadQuery.data],
  );

  const modelsQuery = useTarsModelOptionsQuery({ enabled: !isEdit });

  const userOptions = useMemo(() => userPickerOptions(users), [users]);
  const groupOptions = useMemo(() => groupPickerOptions(groups), [groups]);

  const disabledLabel = useCallback(
    (name: string) => localize('com_ui_tars_kb_disabled_principal', { 0: name }),
    [localize],
  );
  const chatUserOptions = useMemo(
    () => withAssigned(userOptions, chatQuery.data, 'user', disabledLabel),
    [userOptions, chatQuery.data, disabledLabel],
  );
  const chatGroupOptions = useMemo(
    () => withAssigned(groupOptions, chatQuery.data, 'group', disabledLabel),
    [groupOptions, chatQuery.data, disabledLabel],
  );

  useEffect(() => {
    if (!isEdit || downloadLoaded != null || downloadQuery.data == null) {
      return;
    }
    const value = storedDownload
      ? downloadValueOf(storedDownload.mode, storedDownload.principals)
      : INHERIT_DOWNLOAD;
    setDownload(value);
    setDownloadLoaded(value);
  }, [isEdit, downloadLoaded, downloadQuery.data, storedDownload]);

  let downloadStatus: ChatListStatus = 'loading';
  if (downloadLoaded != null) {
    downloadStatus = 'ready';
  } else if (downloadQuery.isError) {
    downloadStatus = 'error';
  }

  useEffect(() => {
    if (!isEdit || chatLoaded != null || chatQuery.data == null) {
      return;
    }
    const lists = listsOf(chatQuery.data);
    setChat(withAdded(lists, pendingChatAdds));
    setChatLoaded(lists);
  }, [isEdit, chatLoaded, chatQuery.data, pendingChatAdds]);

  /**
   * Whoever is newly put on the management list joins the chat list too, so a manager can
   * use what they manage. Taking someone off the management list leaves the chat list alone,
   * and managers already there before this edit are not added.
   */
  const changeManage = (next: PrincipalLists) => {
    const added: PrincipalLists = {
      users: next.users.filter((id) => !manage.users.includes(id)),
      groups: next.groups.filter((id) => !manage.groups.includes(id)),
    };
    setManage(next);
    if (listSize(added) === 0) {
      return;
    }
    if (chatLoaded != null) {
      setChat((prev) => withAdded(prev, added));
    } else {
      setPendingChatAdds((prev) => withAdded(prev, added));
    }
  };

  let chatStatus: ChatListStatus = 'loading';
  if (chatLoaded != null) {
    chatStatus = 'ready';
  } else if (chatQuery.isError) {
    chatStatus = 'error';
  }

  /** The stored management list: what the add button copies when its tab is hidden. */
  const storedManage = useMemo<PrincipalLists>(
    () => ({
      users: knowledgeBase?.allowed_user_ids ?? [],
      groups: knowledgeBase?.allowed_user_group_ids ?? [],
    }),
    [knowledgeBase],
  );

  useEffect(() => {
    if (knowledgeBase == null) {
      setForm(emptyForm);
      setFile(null);
      setManage(EMPTY_LISTS);
      return;
    }
    setForm({
      ...emptyForm,
      name: knowledgeBase.name,
      description: knowledgeBase.description ?? '',
      maxRetrieveCount: String(knowledgeBase.max_retrieve_count ?? DEFAULT_MAX_RETRIEVE),
    });
    setManage(storedManage);
  }, [knowledgeBase, storedManage]);

  /** Default each model picker to pwc_tars' first option, as the original does. */
  useEffect(() => {
    const models = modelsQuery.data;
    if (models == null) {
      return;
    }
    setForm((prev) => ({
      ...prev,
      llmModel: prev.llmModel !== '' ? prev.llmModel : (models.llm[0]?.id ?? ''),
      embeddingModel:
        prev.embeddingModel !== '' ? prev.embeddingModel : (models.embedding[0]?.id ?? ''),
      rerankModel: prev.rerankModel !== '' ? prev.rerankModel : (models.rerank[0]?.id ?? ''),
    }));
  }, [modelsQuery.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const uploadMutation = useUploadTarsKnowledgeBaseMutation();
  const seedMutation = useUploadTarsSeedFileMutation();
  const updateMutation = useUpdateTarsKnowledgeBaseMutation();
  const chatMutation = useSaveTarsKnowledgeBaseChatPermissionsMutation();
  const downloadMutation = useSaveTarsKnowledgeBaseDownloadPermissionsMutation();

  const trimmedName = form.name.trim();
  const retrieveCount = Number(form.maxRetrieveCount);
  const nameInvalid = trimmedName.length < NAME_MIN || trimmedName.length > NAME_MAX;
  const retrieveInvalid =
    !Number.isInteger(retrieveCount) ||
    retrieveCount < RETRIEVE_MIN ||
    retrieveCount > RETRIEVE_MAX;
  const fileUnsupported = file != null && unsupportedFiles([file.name]).length > 0;
  const isSaving =
    uploadMutation.isLoading ||
    seedMutation.isLoading ||
    updateMutation.isLoading ||
    chatMutation.isLoading ||
    downloadMutation.isLoading;
  const canSave =
    !nameInvalid &&
    !retrieveInvalid &&
    !fileUnsupported &&
    (isEdit || form.llmModel !== '') &&
    chatStatus !== 'loading' &&
    downloadStatus !== 'loading' &&
    isDownloadValueComplete(download) &&
    !isSaving;

  const failed = (
    error: unknown,
    fallback: 'com_ui_tars_kb_save_failed' | 'com_ui_tars_kb_chat_save_failed',
  ) => showToast({ message: relayedError(error) ?? localize(fallback), status: 'error' });

  const saved = () => {
    showToast({ message: localize('com_ui_tars_kb_saved'), status: 'success' });
    onClose();
  };

  /** Saves the chat list; on failure says so, since the knowledge base itself was saved. */
  const saveChat = async (knowledgeBaseId: string): Promise<boolean> => {
    try {
      await chatMutation.mutateAsync({ knowledgeBaseId, data: { principals: toPrincipals(chat) } });
      return true;
    } catch (error) {
      showToast({
        message: localize('com_ui_tars_kb_chat_save_failed', {
          0: relayedError(error) ?? localize('com_ui_tars_kb_save_failed'),
        }),
        status: 'error',
      });
      return false;
    }
  };

  /** Saves the download setting; on failure says so, since the knowledge base itself was saved. */
  const saveDownload = async (knowledgeBaseId: string): Promise<boolean> => {
    const mode = download.mode ?? 'inherit';
    try {
      await downloadMutation.mutateAsync({
        knowledgeBaseId,
        data: {
          targetType: 'knowledge_base',
          mode,
          principals: downloadPrincipalsOf(download),
        },
      });
      return true;
    } catch (error) {
      showToast({
        message: localize('com_ui_tars_kb_dl_save_failed', {
          0: relayedError(error) ?? localize('com_ui_tars_kb_save_failed'),
        }),
        status: 'error',
      });
      return false;
    }
  };

  /** Uploads the seed file; on failure says so, since the knowledge base itself was created. */
  const uploadSeedFile = async (knowledgeBaseId: string, seed: File): Promise<boolean> => {
    let reason: string | undefined;
    try {
      const result = await seedMutation.mutateAsync({
        knowledgeBaseId,
        data: documentUploadForm([uploadEntryOf(seed)], { tags: form.tags }),
      });
      const taken = result.uploaded_files_info;
      /** pwc_tars skips a type it cannot read and still answers 200, naming no file. */
      if (!Array.isArray(taken) || taken.length > 0) {
        return true;
      }
      reason = localize('com_error_files_unsupported_type', { 0: seed.name });
    } catch (error) {
      /** A 500 carries only the route's English fallback. */
      reason = relayedStatus(error) === 500 ? undefined : relayedError(error);
    }
    showToast({
      message: localize('com_ui_tars_kb_seed_file_failed', {
        0: reason ?? localize('com_ui_tars_admin_error'),
      }),
      status: 'error',
    });
    return false;
  };

  const saveNewPermissions = async (knowledgeBaseId: string): Promise<boolean> => {
    if (listSize(chat) > 0 && !(await saveChat(knowledgeBaseId))) {
      return false;
    }
    const inherits = download.mode == null || download.mode === 'inherit';
    return inherits || saveDownload(knowledgeBaseId);
  };

  const submitEdit = async (id: string) => {
    try {
      await updateMutation.mutateAsync({
        id,
        data: {
          name: trimmedName,
          description: form.description,
          new_max_retrieve_count: retrieveCount,
          ...(canManageAccess
            ? { allowed_user_ids: manage.users, allowed_user_group_ids: manage.groups }
            : {}),
        },
      });
    } catch (error) {
      failed(error, 'com_ui_tars_kb_save_failed');
      return;
    }
    /** An unread list is left alone; an unchanged one is not rewritten (nor audited). */
    /** On failure the dialog stays open with the edits, so saving again retries. */
    if (chatLoaded != null && !sameLists(chat, chatLoaded) && !(await saveChat(id))) {
      return;
    }
    if (
      downloadLoaded != null &&
      isDownloadValueChanged(download, downloadLoaded) &&
      !(await saveDownload(id))
    ) {
      return;
    }
    saved();
  };

  const submit = async () => {
    if (!canSave) {
      return;
    }
    if (isEdit && knowledgeBase != null) {
      await submitEdit(knowledgeBase.id);
      return;
    }

    const data = new FormData();
    data.append('knowledgeName', trimmedName);
    data.append('description', form.description);
    data.append('tags', form.tags);
    data.append('llmModel', form.llmModel);
    data.append('embeddingModel', form.embeddingModel);
    data.append('rerankModel', form.rerankModel);
    data.append('maxRetrieveCount', String(retrieveCount));
    data.append('allowedUserIds', JSON.stringify(manage.users));
    data.append('allowedUserGroupIds', JSON.stringify(manage.groups));
    let created: Record<string, unknown>;
    try {
      created = await uploadMutation.mutateAsync(data);
    } catch (error) {
      failed(error, 'com_ui_tars_kb_save_failed');
      return;
    }
    const createdId = created?.knowledge_base_id;
    if (typeof createdId !== 'string') {
      onClose();
      return;
    }
    /**
     * The base exists either way, so the dialog closes: the permissions can be set again by
     * editing it, and the file uploaded again from inside it. Neither failure skips the other.
     */
    const permissionsSaved = await saveNewPermissions(createdId);
    const seeded = file == null || (await uploadSeedFile(createdId, file));
    if (!permissionsSaved || !seeded) {
      onClose();
      return;
    }
    saved();
  };

  /**
   * An empty list means pwc_tars offered no usable model — its API key check or
   * health probe rejected them all. A disabled picker cannot say that, so the
   * reason is spelled out instead of leaving a control that does nothing.
   */
  const modelField = (
    id: string,
    label: string,
    key: 'llmModel' | 'embeddingModel' | 'rerankModel',
    options: { id: string; name: string }[],
  ) => (
    <div className="space-y-1.5">
      <Label id={`${id}-label`}>{label}</Label>
      {!modelsQuery.isFetching && options.length === 0 ? (
        <p className="border-border-light text-text-secondary flex h-10 items-center rounded-md border px-3 text-sm">
          {localize('com_ui_tars_kb_no_models')}
        </p>
      ) : (
        <Dropdown
          {...dropdownSearch}
          value={form[key]}
          onChange={(value) => set(key, value)}
          options={options.map((option) => ({ value: option.id, label: option.name }))}
          aria-labelledby={`${id}-label`}
          disabled={modelsQuery.isFetching}
          variant="field"
          className="w-full"
        />
      )}
    </div>
  );

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize(isEdit ? 'com_ui_tars_kb_edit' : 'com_ui_tars_kb_new')}
        showCloseButton={true}
        /**
         * The access pickers open their lists inline, so any scrolling ancestor
         * clips them. Where the whole form fits, nothing scrolls and the lists
         * may hang past the dialog's edge; shorter screens keep the scroll area.
         */
        className="w-11/12 md:max-w-4xl [@media(min-height:640px)]:overflow-visible"
        /** The pickers are wide; without this the footer is pushed off the dialog. */
        mainClassName="min-w-0"
        main={
          <div className="max-h-[70vh] min-w-0 space-y-4 overflow-y-auto pr-1 [@media(min-height:640px)]:max-h-none [@media(min-height:640px)]:overflow-visible">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="min-w-0 space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="tars-kb-name">
                    {localize('com_ui_tars_kb_name')}
                    <span className="text-pwc-danger ml-0.5">*</span>
                  </Label>
                  <Input
                    id="tars-kb-name"
                    value={form.name}
                    onChange={(event) => set('name', event.target.value)}
                    placeholder={localize('com_ui_tars_kb_name_placeholder')}
                  />
                  {form.name !== '' && nameInvalid && (
                    <p className="text-pwc-danger text-xs">
                      {localize('com_ui_tars_kb_name_invalid', {
                        0: String(NAME_MIN),
                        1: String(NAME_MAX),
                      })}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tars-kb-retrieve">
                    {localize('com_ui_tars_kb_max_retrieve')}
                    <span className="text-pwc-danger ml-0.5">*</span>
                  </Label>
                  <Input
                    id="tars-kb-retrieve"
                    type="number"
                    min={RETRIEVE_MIN}
                    max={RETRIEVE_MAX}
                    value={form.maxRetrieveCount}
                    onChange={(event) => set('maxRetrieveCount', event.target.value)}
                  />
                  {retrieveInvalid && (
                    <p className="text-pwc-danger text-xs">
                      {localize('com_ui_tars_kb_max_retrieve_invalid', {
                        0: String(RETRIEVE_MIN),
                        1: String(RETRIEVE_MAX),
                      })}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tars-kb-description">{localize('com_ui_description')}</Label>
                  <textarea
                    id="tars-kb-description"
                    rows={2}
                    value={form.description}
                    onChange={(event) => set('description', event.target.value)}
                    placeholder={localize('com_ui_tars_kb_description_placeholder')}
                    className="border-border-control text-text-primary focus:ring-border-heavy w-full rounded-lg border bg-transparent px-3 py-2 text-sm focus:ring-2 focus:outline-none"
                  />
                </div>
              </div>

              <KnowledgePermissions
                canManageAccess={canManageAccess}
                manage={manage}
                onManageChange={changeManage}
                chat={chat}
                onChatChange={setChat}
                chatStatus={chatStatus}
                userOptions={userOptions}
                groupOptions={groupOptions}
                chatUserOptions={chatUserOptions}
                chatGroupOptions={chatGroupOptions}
                download={download}
                onDownloadChange={setDownload}
                downloadStatus={downloadStatus}
              />
            </div>

            {!isEdit && (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  {modelField(
                    'tars-kb-llm',
                    localize('com_ui_tars_kb_llm_model'),
                    'llmModel',
                    modelsQuery.data?.llm ?? [],
                  )}
                  {modelField(
                    'tars-kb-embedding',
                    localize('com_ui_tars_kb_embedding_model'),
                    'embeddingModel',
                    modelsQuery.data?.embedding ?? [],
                  )}
                  {modelField(
                    'tars-kb-rerank',
                    localize('com_ui_tars_kb_rerank_model'),
                    'rerankModel',
                    modelsQuery.data?.rerank ?? [],
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tars-kb-tags">{localize('com_ui_tars_kb_tags')}</Label>
                    <Input
                      id="tars-kb-tags"
                      value={form.tags}
                      onChange={(event) => set('tags', event.target.value)}
                      placeholder={localize('com_ui_tars_kb_tags_placeholder')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tars-kb-file">{localize('com_ui_tars_kb_seed_file')}</Label>
                    <Input
                      id="tars-kb-file"
                      type="file"
                      accept={UPLOAD_ACCEPT}
                      aria-invalid={fileUnsupported}
                      aria-describedby="tars-kb-file-types"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                    {file != null && fileUnsupported && (
                      <p role="alert" className="text-status-error-strong text-xs break-all">
                        {localize('com_error_files_unsupported_type', { 0: file.name })}
                      </p>
                    )}
                    <p id="tars-kb-file-types" className="text-text-secondary text-xs">
                      {localize('com_ui_tars_kb_upload_types', { 0: UPLOAD_TYPES_LABEL })}
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={submit} disabled={!canSave}>
            {isSaving ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
