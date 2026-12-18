import { useEffect, useId, useMemo, useState } from 'react';
import { Crown, UserCheck, Users } from 'lucide-react';
import { PrincipalType } from 'librechat-data-provider';
import {
  Alert,
  Button,
  Spinner,
  Skeleton,
  OGDialog,
  OGDialogTitle,
  OGDialogHeader,
  OGDialogFooter,
  OGDialogContent,
  OGDialogDescription,
  useToastContext,
} from '@librechat/client';
import type {
  TPrincipal,
  TTarsWorkflowShare,
  TTarsWorkflowShareRole,
  TTarsWorkflowShareBlock,
  TTarsWorkflowShareInput,
  TTarsWorkflowShareProject,
  TTarsWorkflowShareBlockedError,
} from 'librechat-data-provider';
import type { WorkflowShareRequest } from './message';
import {
  useTarsWorkflowSharesQuery,
  usePrincipalDirectoryQuery,
  useSaveTarsWorkflowSharesMutation,
} from '~/data-provider';
import DirectoryPeoplePicker from '~/components/Sharing/PeoplePicker/DirectoryPeoplePicker';
import { SelectedPrincipalsList } from '~/components/Sharing/PeoplePicker';
import { MenuContainerContext } from '~/components/Sharing/container';
import WorkflowRolePicker, { WORKFLOW_ROLE_NAME_KEYS } from './Roles';
import { principalKey } from '~/components/Sharing/shareChanges';
import { useLocalize } from '~/hooks';

/** One row of the dialog's working list. */
interface DraftShare {
  principal: TPrincipal;
  role: TTarsWorkflowShareRole;
  /** A disabled user or group can only keep its role or be removed (pwc_tars's rule). */
  isActive: boolean;
}

const DEFAULT_ROLE: TTarsWorkflowShareRole = 'viewer';

const fromShare = (share: TTarsWorkflowShare): DraftShare => ({
  principal: {
    type: share.principal_type === 'group' ? PrincipalType.GROUP : PrincipalType.USER,
    idOnTheSource: share.principal_id,
    name: share.name,
    email: share.email ?? undefined,
    source: 'tars',
  },
  role: share.role,
  isActive: share.is_active,
});

/** A directory pick carries the pwc_tars id as `idOnTheSource`; LibreChat's own id is not ours. */
const fromPick = (principal: TPrincipal): DraftShare => ({
  principal: { ...principal, id: undefined, source: 'tars' },
  role: DEFAULT_ROLE,
  isActive: true,
});

const toInput = ({ principal, role }: DraftShare): TTarsWorkflowShareInput => ({
  principal_type: principal.type === PrincipalType.GROUP ? 'group' : 'user',
  principal_id: principal.idOnTheSource ?? '',
  role,
});

const signatureOf = (shares: TTarsWorkflowShareInput[]): string =>
  shares
    .map((share) => `${share.principal_type}:${share.principal_id}:${share.role}`)
    .sort()
    .join('|');

const blockedOf = (error: unknown): TTarsWorkflowShareBlock[] | null => {
  const body = (error as { response?: { data?: Partial<TTarsWorkflowShareBlockedError> } })
    ?.response?.data;
  return body?.error === 'TARS_WORKFLOW_SHARE_NO_ACCESS' && Array.isArray(body.blocked)
    ? body.blocked
    : null;
};

/** pwc_tars's own reason for a 400 (written for the operator); otherwise the generic line. */
const reasonOf = (error: unknown): string | null => {
  const response = (error as { response?: { status?: number; data?: { error?: unknown } } })
    ?.response;
  return response?.status === 400 && typeof response.data?.error === 'string'
    ? response.data.error
    : null;
};

function CreatorLine({ project }: { project: TTarsWorkflowShareProject }) {
  const localize = useLocalize();
  return (
    <div
      className="border-border-light text-text-secondary flex items-center gap-2 rounded-xl border px-3 py-2 text-sm"
      data-testid="workflow-share-creator"
    >
      <Crown className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {project.ownerIsSystem
          ? localize('com_ui_langflow_share_creator_system')
          : localize('com_ui_langflow_share_creator', { 0: project.ownerName ?? '' })}
      </span>
    </div>
  );
}

function BlockedPeople({ blocked }: { blocked: TTarsWorkflowShareBlock[] }) {
  const localize = useLocalize();
  const labelOf = (block: TTarsWorkflowShareBlock) => {
    if (block.standing === 'disabled') {
      return localize('com_ui_langflow_share_blocked_disabled', { 0: block.name });
    }
    if (block.standing === 'deleted') {
      return localize('com_ui_langflow_share_blocked_deleted', { 0: block.name });
    }
    return block.name;
  };
  return (
    <Alert variant="error">
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{localize('com_ui_langflow_share_blocked')}</p>
        <ul className="list-disc space-y-0.5 ps-4">
          {blocked.map((block) => (
            <li key={block.principal_id} className="break-words">
              {labelOf(block)}
            </li>
          ))}
        </ul>
        <p className="text-xs">{localize('com_ui_langflow_share_blocked_hint')}</p>
      </div>
    </Alert>
  );
}

/**
 * Shares a Workflow project with pwc_tars users and groups as 檢視者, 編輯者 or 擁有者. It
 * opens when the Workflow iframe asks (the project's 分享 item) and saves the whole list to
 * pwc_tars through LibreChat, which checks the operator and audits the change. The creator is
 * shown apart: always an owner, never on the list.
 */
export default function WorkflowShareDialog({
  request,
  onClose,
}: {
  request: WorkflowShareRequest | null;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const peopleSectionId = useId();
  const [menuContainer, setMenuContainer] = useState<HTMLElement | null>(null);
  const projectId = request?.projectId ?? null;
  const { data, isLoading, isError } = useTarsWorkflowSharesQuery(projectId);
  const { data: directory } = usePrincipalDirectoryQuery({ enabled: projectId != null });
  const mutation = useSaveTarsWorkflowSharesMutation(projectId ?? '');

  const [drafts, setDrafts] = useState<DraftShare[]>([]);
  const [pending, setPending] = useState<TPrincipal[]>([]);
  const [blocked, setBlocked] = useState<TTarsWorkflowShareBlock[]>([]);

  useEffect(() => {
    setDrafts(data ? data.shares.map(fromShare) : []);
    setPending([]);
    setBlocked([]);
  }, [data, projectId]);

  const memberCounts = useMemo(
    () =>
      new Map(
        (directory?.groups ?? []).map((group) => [group.idOnTheSource ?? '', group.memberCount]),
      ),
    [directory],
  );
  const byKey = useMemo(
    () => new Map(drafts.map((draft) => [principalKey(draft.principal), draft])),
    [drafts],
  );
  const principals = useMemo(
    () =>
      drafts.map(({ principal }) =>
        principal.type === PrincipalType.GROUP && principal.memberCount == null
          ? { ...principal, memberCount: memberCounts.get(principal.idOnTheSource ?? '') ?? 0 }
          : principal,
      ),
    [drafts, memberCounts],
  );

  const additions = pending
    .map(fromPick)
    .filter((draft) => draft.principal.idOnTheSource && !byKey.has(principalKey(draft.principal)));
  const wanted = [...drafts, ...additions].map(toInput);
  const hasChanges = data != null && signatureOf(wanted) !== signatureOf(data.shares);

  const edit = (next: (current: DraftShare[]) => DraftShare[]) => {
    setBlocked([]);
    setDrafts(next);
  };

  const addPeople = (people: TPrincipal[]) =>
    edit((current) => {
      const known = new Set(current.map((draft) => principalKey(draft.principal)));
      const added = people
        .map(fromPick)
        .filter(
          (draft) => draft.principal.idOnTheSource && !known.has(principalKey(draft.principal)),
        );
      return added.length === 0 ? current : [...current, ...added];
    });

  const removePerson = (key: string) =>
    edit((current) => current.filter((draft) => principalKey(draft.principal) !== key));

  const changeRole = (key: string, role: TTarsWorkflowShareRole) =>
    edit((current) =>
      current.map((draft) => (principalKey(draft.principal) === key ? { ...draft, role } : draft)),
    );

  const renderRole = (principal: TPrincipal, key: string) => {
    const draft = byKey.get(key);
    if (!draft) {
      return null;
    }
    const roleName = localize(WORKFLOW_ROLE_NAME_KEYS[draft.role]);
    if (!draft.isActive) {
      return (
        <span className="text-text-secondary px-3 py-2 text-sm">
          {localize('com_ui_langflow_share_disabled_role', { 0: roleName })}
        </span>
      );
    }
    return (
      <WorkflowRolePicker
        role={draft.role}
        onChange={(role) => changeRole(key, role)}
        ariaLabel={`${localize('com_ui_role_select')}: ${principal.name ?? ''} (${roleName})`}
        className="min-w-0"
      />
    );
  };

  const save = () =>
    mutation.mutate(
      { shares: wanted },
      {
        onSuccess: () => {
          showToast({ message: localize('com_ui_langflow_share_saved'), status: 'success' });
          onClose();
        },
        onError: (error) => {
          const refused = blockedOf(error);
          if (refused) {
            setBlocked(refused);
            return;
          }
          showToast({
            message: reasonOf(error) ?? localize('com_ui_langflow_share_save_failed'),
            status: 'error',
          });
        },
      },
    );

  const title = data?.project.name || request?.projectName || '';

  const renderBody = () => {
    if (isLoading) {
      return (
        <div className="space-y-2" aria-live="polite">
          <span className="sr-only">{localize('com_ui_loading')}</span>
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-[3.875rem] w-full rounded-xl" />
        </div>
      );
    }
    if (isError || !data) {
      return <Alert variant="error">{localize('com_ui_langflow_share_load_failed')}</Alert>;
    }
    return (
      <div className="w-full space-y-3">
        <DirectoryPeoplePicker
          onAddPeople={addPeople}
          onPendingChange={setPending}
          excludeIds={[
            ...drafts.map((draft) => draft.principal.idOnTheSource),
            data.project.ownerTarsId ?? undefined,
          ]}
        />
        {blocked.length > 0 && <BlockedPeople blocked={blocked} />}
        <CreatorLine project={data.project} />
        {drafts.length === 0 ? (
          <div className="border-border-light rounded-xl border border-dashed px-5 py-8 text-center">
            <div className="bg-surface-tertiary text-text-secondary mx-auto flex size-10 items-center justify-center rounded-full">
              <Users className="size-5" aria-hidden="true" />
            </div>
            <p className="text-text-primary mt-3 text-sm font-medium">
              {localize('com_ui_no_individual_resource_access')}
            </p>
            <p className="text-text-secondary mt-1 text-xs">
              {localize('com_ui_search_above_to_add_people')}
            </p>
          </div>
        ) : (
          <SelectedPrincipalsList
            principles={principals}
            onRemoveHandler={removePerson}
            renderRole={renderRole}
          />
        )}
      </div>
    );
  };

  return (
    <MenuContainerContext.Provider value={menuContainer}>
      <OGDialog open={request != null} onOpenChange={(open) => !open && onClose()} modal>
        <OGDialogContent
          ref={setMenuContainer}
          className="flex max-h-[90dvh] w-11/12 max-w-5xl flex-col gap-0 overflow-visible p-0"
          data-testid="workflow-share-dialog"
        >
          <OGDialogHeader className="shrink-0 px-5 py-5 pe-14 text-start sm:px-6">
            <div className="flex items-start gap-3">
              <div className="border-border-light bg-surface-secondary text-text-secondary flex size-10 shrink-0 items-center justify-center rounded-xl border">
                <Users className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <OGDialogTitle className="truncate text-xl leading-7">
                  {localize('com_ui_langflow_share_title', { 0: title })}
                </OGDialogTitle>
                <OGDialogDescription>
                  {localize('com_ui_langflow_share_description')}
                </OGDialogDescription>
              </div>
            </div>
          </OGDialogHeader>

          <div
            className="min-h-0 flex-1 overflow-y-auto px-5 py-3 sm:px-6 sm:py-4"
            aria-busy={isLoading}
          >
            <section aria-labelledby={peopleSectionId} className="w-full min-w-0">
              <div className="flex items-center justify-between gap-3 px-1 pb-3">
                <h3
                  id={peopleSectionId}
                  className="text-text-primary flex min-w-0 items-center gap-2 text-sm font-semibold"
                >
                  <UserCheck className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{localize('com_ui_user_group_permissions')}</span>
                </h3>
                <span className="bg-surface-tertiary text-text-secondary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium">
                  {drafts.length}
                </span>
              </div>
              {renderBody()}
            </section>
          </div>

          <OGDialogFooter className="shrink-0 gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-end sm:space-x-0 sm:px-6">
            <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
              {localize('com_ui_cancel')}
            </Button>
            <Button
              variant="submit"
              onClick={save}
              disabled={mutation.isLoading || !hasChanges}
              className="w-full sm:w-auto"
            >
              {mutation.isLoading ? (
                <span className="flex items-center gap-2">
                  <Spinner className="size-4" />
                  {localize('com_ui_saving')}
                </span>
              ) : (
                localize('com_ui_save')
              )}
            </Button>
          </OGDialogFooter>
        </OGDialogContent>
      </OGDialog>
    </MenuContainerContext.Provider>
  );
}
