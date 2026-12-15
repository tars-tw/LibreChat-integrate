import { useMemo, useState } from 'react';
import { Plus, Search, Trash2, UserX } from 'lucide-react';
import {
  Alert,
  Input,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TTarsGroupMember, TTarsUserGroupWithMembers } from 'librechat-data-provider';
import {
  useTarsUsersQuery,
  useAddTarsUserGroupMembersMutation,
  useRemoveTarsUserGroupMemberMutation,
} from '~/data-provider';
import { usersLosingAccess } from './helpers';
import { useLocalize } from '~/hooks';

const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

/**
 * A group's member list, with add and remove. Candidates come from the shared
 * user listing minus whoever is already a member, so the dialog never offers a
 * duplicate.
 */
export default function GroupMembersModal({
  group,
  onOpenChange,
}: {
  group: TTarsUserGroupWithMembers;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<TTarsGroupMember | null>(null);

  /** Feeds both the add candidates and the remove warning, so it loads with the dialog. */
  const { data: users = [], isLoading: usersLoading } = useTarsUsersQuery();
  const usersById = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);

  const members = useMemo(() => group.user_list ?? [], [group.user_list]);
  const memberIds = useMemo(() => new Set(members.map((member) => member.id)), [members]);

  const candidates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users
      .filter((user) => !memberIds.has(user.id))
      .filter(
        (user) =>
          !query ||
          [user.username, user.display_name, user.email]
            .filter(Boolean)
            .some((field) => (field as string).toLowerCase().includes(query)),
      );
  }, [users, memberIds, search]);

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const addMutation = useAddTarsUserGroupMembersMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_groups_members_added'), status: 'success' });
      setAdding(false);
      setSelectedIds(new Set());
      setSearch('');
    },
    onError,
  });

  const removeMutation = useRemoveTarsUserGroupMemberMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_groups_member_removed'), status: 'success' });
      setRemoving(null);
    },
    onError,
  });

  const toggleCandidate = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  if (removing != null) {
    /** pwc_tars refuses to leave an account with no role and no group, so this blocks. */
    const removingLosesAccess = usersLosingAccess(group.id, [removing.id], usersById).length > 0;
    return (
      <OGDialog open={true} onOpenChange={(open) => !open && setRemoving(null)}>
        <OGDialogTemplate
          title={localize('com_ui_tars_groups_remove_member')}
          showCloseButton={true}
          className="w-11/12 max-w-md"
          main={
            <div className="space-y-2">
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_groups_remove_member_confirm', {
                  name: removing.username,
                  group: group.name,
                })}
              </p>
              {removingLosesAccess && (
                <p className="border-status-warning-border bg-status-warning-subtle text-status-warning rounded-lg border p-3 text-sm">
                  {localize('com_ui_tars_groups_remove_member_no_access', {
                    name: removing.username,
                  })}
                </p>
              )}
            </div>
          }
          buttons={
            <Button
              variant="destructive"
              onClick={() => removeMutation.mutate({ id: group.id, userId: removing.id })}
              disabled={removeMutation.isLoading || usersLoading || removingLosesAccess}
            >
              {removeMutation.isLoading ? <Spinner /> : localize('com_ui_delete')}
            </Button>
          }
        />
      </OGDialog>
    );
  }

  return (
    <OGDialog open={true} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={`${group.name} — ${localize('com_ui_tars_groups_members')}`}
        showCloseButton={true}
        showCancelButton={!adding}
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            {group.is_syncbyad === true && (
              <Alert variant="info" role="note">
                {localize('com_ui_tars_groups_members_ad_note')}
              </Alert>
            )}
            {!adding && (
              <>
                <Button variant="outline" onClick={() => setAdding(true)}>
                  <Plus className="icon-sm mr-1" />
                  {localize('com_ui_tars_groups_add_members')}
                </Button>
                {members.length === 0 ? (
                  <div className="text-text-secondary flex flex-col items-center gap-2 py-10">
                    <UserX className="h-6 w-6" aria-hidden="true" />
                    <p className="text-sm">{localize('com_ui_tars_groups_members_empty')}</p>
                  </div>
                ) : (
                  <div className="border-border-light overflow-hidden rounded-lg border">
                    <table className="w-full text-sm">
                      <thead className="bg-surface-secondary text-text-secondary text-left">
                        <tr>
                          <th className="px-3 py-2 font-medium">
                            {localize('com_ui_tars_users_username')}
                          </th>
                          <th className="px-3 py-2 font-medium">{localize('com_auth_email')}</th>
                          <th className="px-3 py-2 font-medium">
                            {localize('com_ui_tars_users_status')}
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            {localize('com_ui_actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((member) => (
                          <tr key={member.id} className="border-border-light border-t">
                            <td className="text-text-primary px-3 py-2">{member.username}</td>
                            <td className="text-text-secondary px-3 py-2">{member.email || '—'}</td>
                            <td className="text-text-secondary px-3 py-2">
                              {member.status === 'active'
                                ? localize('com_ui_tars_users_enabled')
                                : localize('com_ui_tars_users_disabled')}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  aria-label={localize('com_ui_tars_groups_remove_member')}
                                  title={localize('com_ui_tars_groups_remove_member')}
                                  onClick={() => setRemoving(member)}
                                  className="text-text-secondary hover:bg-surface-tertiary rounded p-1.5 hover:text-red-500"
                                >
                                  <Trash2 className="icon-sm" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {adding && (
              <>
                <div className="relative">
                  <Search className="icon-sm text-text-secondary pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={localize('com_ui_tars_users_search')}
                    className="pl-9"
                  />
                </div>
                {usersLoading && (
                  <div className="flex h-32 items-center justify-center">
                    <Spinner />
                  </div>
                )}
                {!usersLoading && candidates.length === 0 && (
                  <p className="text-text-secondary py-8 text-center text-sm">
                    {localize('com_ui_tars_groups_no_candidates')}
                  </p>
                )}
                {!usersLoading && candidates.length > 0 && (
                  <div className="border-border-light max-h-64 overflow-y-auto rounded-lg border p-2">
                    {candidates.map((user) => (
                      <label
                        key={user.id}
                        className="flex cursor-pointer items-center gap-2 py-1 text-sm"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={selectedIds.has(user.id)}
                          onChange={() => toggleCandidate(user.id)}
                        />
                        <span className="text-text-primary truncate">{user.username}</span>
                        <span className="text-text-secondary truncate text-xs">
                          {user.email ?? ''}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        }
        buttons={
          adding ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setAdding(false);
                  setSelectedIds(new Set());
                  setSearch('');
                }}
              >
                {localize('com_ui_cancel')}
              </Button>
              <Button
                variant="submit"
                disabled={selectedIds.size === 0 || addMutation.isLoading}
                onClick={() => addMutation.mutate({ id: group.id, userIds: [...selectedIds] })}
              >
                {addMutation.isLoading ? <Spinner /> : localize('com_ui_save')}
              </Button>
            </>
          ) : undefined
        }
      />
    </OGDialog>
  );
}
