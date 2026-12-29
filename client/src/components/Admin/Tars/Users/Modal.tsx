import { useMemo, useState } from 'react';
import {
  Input,
  Label,
  Button,
  Switch,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TTarsUser, TTarsUserInput, TTarsUserUpdate } from 'librechat-data-provider';
import type { RoleOption, GroupOption } from './helpers';
import {
  useTarsSsoConfigsQuery,
  useCreateTarsUserMutation,
  useUpdateTarsUserMutation,
  useProvisionTarsAdAccountsMutation,
} from '~/data-provider';
import { ACTIVE, INACTIVE, csvToIds, idsToCsv, isActive, isAdAccount } from './helpers';
import { isSsoConfigEnabled } from '../SystemSettings/helpers';
import { RoleSelect, GroupSelect } from './Fields';
import AdUserPicker from './AdUserPicker';
import { useLocalize } from '~/hooks';

const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_USERNAME_LENGTH = 4;
const MIN_PASSWORD_LENGTH = 8;
/** pwc_tars `sso_type_id` 1 is LDAP — the only provider with a user whitelist. */
const LDAP_SSO_TYPES = new Set(['1', 'LDAP', 'ldap']);

type FormState = {
  username: string;
  email: string;
  password: string;
  displayName: string;
  roleId: string;
  groupIds: Set<string>;
  enabled: boolean;
};

const toFormState = (user?: TTarsUser): FormState => ({
  username: user?.username ?? '',
  email: user?.email ?? '',
  password: '',
  displayName: user?.display_name ?? '',
  roleId: user?.role_id != null ? String(user.role_id) : '',
  groupIds: new Set(csvToIds(user?.user_group_id)),
  enabled: user ? isActive(user) : true,
});

export default function UserModal({
  open,
  user,
  roles,
  groups,
  ssoEnabled,
  ssoType,
  onOpenChange,
}: {
  open: boolean;
  user?: TTarsUser;
  roles: RoleOption[];
  groups: GroupOption[];
  ssoEnabled: boolean;
  ssoType: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const isEdit = user != null;
  const isAd = user != null && isAdAccount(user);
  /** The signed-in admin may not change their own role or disable themselves. */
  const isSelf = user?.is_self === true;

  const [form, setForm] = useState<FormState>(() => toFormState(user));
  const [adMode, setAdMode] = useState(false);
  const [adConfigId, setAdConfigId] = useState('');
  const [showValidationErrors, setShowValidationErrors] = useState(false);

  const ldapAvailable = !isEdit && ssoEnabled && LDAP_SSO_TYPES.has(String(ssoType ?? ''));
  const { data: ssoConfigs } = useTarsSsoConfigsQuery({ enabled: adMode });
  const adConfigs = useMemo(() => (ssoConfigs ?? []).filter(isSsoConfigEnabled), [ssoConfigs]);
  const adConfig = adConfigs.find(({ id }) => id === adConfigId) ?? adConfigs[0];
  /** The members of a group imported from AD are AD's to decide, so pwc_tars refuses them here. */
  const groupOptions = useMemo(
    () => (adMode ? groups.filter((group) => !group.is_syncbyad) : groups),
    [adMode, groups],
  );

  const onError = (error: unknown) =>
    showToast({
      message:
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const createMutation = useCreateTarsUserMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_users_created'), status: 'success' });
      onOpenChange(false);
    },
    onError,
  });
  const updateMutation = useUpdateTarsUserMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_users_updated'), status: 'success' });
      onOpenChange(false);
    },
    onError,
  });
  /** AD accounts start with the default role; another one is set once the account exists. */
  const adRoleMutation = useUpdateTarsUserMutation({
    onSuccess: () =>
      showToast({ message: localize('com_ui_tars_users_created'), status: 'success' }),
    onError: () =>
      showToast({ message: localize('com_ui_tars_users_ad_role_failed'), status: 'error' }),
    onSettled: () => onOpenChange(false),
  });
  const provisionMutation = useProvisionTarsAdAccountsMutation({
    onSuccess: ({ results: [result] }) => {
      if (result.status === 'skipped' || result.status === 'failed') {
        showToast({ message: result.message, status: 'error' });
        return;
      }
      if (result.status === 'created' && form.roleId !== '' && result.user_id) {
        adRoleMutation.mutate({ id: result.user_id, data: { role_id: form.roleId } });
        return;
      }
      showToast(
        result.status === 'created'
          ? { message: localize('com_ui_tars_users_created'), status: 'success' }
          : {
              message:
                result.message ||
                localize('com_ui_tars_users_ad_exists', { name: result.username }),
              status: 'warning',
            },
      );
      onOpenChange(false);
    },
    onError,
  });
  const isSaving = [createMutation, updateMutation, provisionMutation, adRoleMutation].some(
    (mutation) => mutation.isLoading,
  );

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const toggleGroup = (id: string) =>
    setForm((prev) => {
      const groupIds = new Set(prev.groupIds);
      if (groupIds.has(id)) {
        groupIds.delete(id);
      } else {
        groupIds.add(id);
      }
      return { ...prev, groupIds };
    });

  const fail = (messageKey: Parameters<typeof localize>[0]) => {
    showToast({ message: localize(messageKey), status: 'error' });
    return false;
  };

  /** An account must end up with a permission source: its own role, a group, or both. */
  const hasPermissionSource = () => form.roleId !== '' || form.groupIds.size > 0;

  const validate = (): boolean => {
    if (adMode) {
      return adConfig != null && form.username !== '';
    }
    if (!hasPermissionSource()) {
      return fail('com_ui_tars_users_role_or_group_required');
    }
    if (isEdit) {
      return isAd || EMAIL_PATTERN.test(form.email.trim())
        ? true
        : fail('com_ui_tars_users_email_invalid');
    }
    const username = form.username.trim();
    if (username.length < MIN_USERNAME_LENGTH || !USERNAME_PATTERN.test(username)) {
      return fail('com_ui_tars_users_username_rule');
    }
    if (!EMAIL_PATTERN.test(form.email.trim())) {
      return fail('com_ui_tars_users_email_invalid');
    }
    if (form.password.length < MIN_PASSWORD_LENGTH) {
      return fail('com_ui_tars_users_password_min');
    }
    return true;
  };

  const handleSave = () => {
    setShowValidationErrors(true);

    if (!validate()) {
      return;
    }

    if (isEdit) {
      const update: TTarsUserUpdate = {
        display_name: form.displayName.trim(),
        role_id: form.roleId === '' ? null : form.roleId,
        user_group_id: idsToCsv([...form.groupIds]),
        status: form.enabled ? ACTIVE : INACTIVE,
      };
      if (!isAd) {
        update.email = form.email.trim();
      }
      updateMutation.mutate({ id: user.id, data: update });
      return;
    }

    if (adMode) {
      provisionMutation.mutate({
        id: adConfig.id,
        data: {
          usernames: [form.username],
          add_group_ids: [...form.groupIds],
          remove_group_ids: [],
          create_missing: true,
        },
      });
      return;
    }

    const input: TTarsUserInput = {
      username: form.username.trim(),
      email: form.email.trim(),
      password: form.password,
      display_name: form.displayName.trim(),
      role_id: form.roleId === '' ? null : form.roleId,
      user_group_id: idsToCsv([...form.groupIds]),
      status: form.enabled ? ACTIVE : INACTIVE,
    };
    createMutation.mutate(input);
  };

  const handleAdModeChange = (checked: boolean) => {
    setAdMode(checked);
    setShowValidationErrors(false);
    setForm(toFormState());
  };

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={isEdit ? localize('com_ui_tars_users_edit') : localize('com_ui_tars_users_add')}
        showCloseButton={true}
        /* Overflow stays visible so the group list can drop below the dialog instead of being
           clipped by its scroll box; a screen too short for the dialog scrolls it again. */
        className="w-11/12 overflow-visible md:max-w-2xl [@media(max-height:840px)]:overflow-y-auto"
        main={
          <div className="space-y-5">
            {ldapAvailable && (
              <div className="bg-surface-secondary flex items-center justify-between gap-4 rounded-lg px-3 py-2.5">
                <Label htmlFor="tars-user-ad-mode">{localize('com_ui_tars_users_ad_mode')}</Label>
                <Switch
                  id="tars-user-ad-mode"
                  aria-label={localize('com_ui_tars_users_ad_mode')}
                  checked={adMode}
                  onCheckedChange={handleAdModeChange}
                />
              </div>
            )}

            {adMode ? (
              <AdUserPicker
                configs={adConfigs}
                config={adConfig}
                username={form.username}
                invalid={showValidationErrors && form.username === ''}
                disabled={isSaving}
                onConfigChange={(id) => {
                  setAdConfigId(id);
                  set('username', '');
                }}
                onChange={(username) => set('username', username)}
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="tars-user-username">
                    {localize('com_ui_tars_users_username')}
                    {!isEdit && <span className="text-status-error-strong"> *</span>}
                  </Label>
                  <Input
                    id="tars-user-username"
                    className="mt-1"
                    aria-invalid={
                      showValidationErrors &&
                      !isEdit &&
                      (form.username.trim().length < MIN_USERNAME_LENGTH ||
                        !USERNAME_PATTERN.test(form.username.trim()))
                    }
                    value={form.username}
                    disabled={isEdit}
                    onChange={(e) => set('username', e.target.value)}
                  />
                  {showValidationErrors &&
                    !isEdit &&
                    (form.username.trim().length < MIN_USERNAME_LENGTH ||
                      !USERNAME_PATTERN.test(form.username.trim())) && (
                      <p className="text-status-error-strong mt-1 text-xs">
                        {localize('com_ui_tars_models_required')}
                      </p>
                    )}
                </div>
                <div>
                  <Label htmlFor="tars-user-display-name">
                    {localize('com_ui_tars_users_display_name')}
                  </Label>
                  <Input
                    id="tars-user-display-name"
                    className="mt-1"
                    value={form.displayName}
                    onChange={(e) => set('displayName', e.target.value)}
                  />
                </div>

                <div>
                  <Label htmlFor="tars-user-email">
                    {localize('com_auth_email')}
                    {!isAd && <span className="text-status-error-strong"> *</span>}
                  </Label>
                  <Input
                    id="tars-user-email"
                    type="email"
                    className="mt-1"
                    aria-invalid={
                      showValidationErrors && !isAd && !EMAIL_PATTERN.test(form.email.trim())
                    }
                    value={form.email}
                    disabled={isAd}
                    onChange={(e) => set('email', e.target.value)}
                  />
                  {showValidationErrors && !isAd && !EMAIL_PATTERN.test(form.email.trim()) && (
                    <p className="text-status-error-strong mt-1 text-xs">
                      {localize('com_ui_tars_models_required')}
                    </p>
                  )}
                </div>
                {!isEdit && (
                  <div>
                    <Label htmlFor="tars-user-password">
                      {localize('com_ui_tars_users_password')}
                      <span className="text-status-error-strong"> *</span>
                    </Label>
                    <Input
                      id="tars-user-password"
                      type="password"
                      className="mt-1"
                      aria-invalid={
                        showValidationErrors && form.password.length < MIN_PASSWORD_LENGTH
                      }
                      value={form.password}
                      onChange={(e) => set('password', e.target.value)}
                    />
                    {showValidationErrors && form.password.length < MIN_PASSWORD_LENGTH && (
                      <p className="text-status-error-strong mt-1 text-xs">
                        {localize('com_ui_tars_models_required')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="border-border-light grid items-start gap-x-4 gap-y-2 border-t pt-5 md:grid-cols-2">
              <RoleSelect
                id="tars-user-role"
                value={form.roleId}
                roles={roles}
                disabled={isSelf}
                placeholder={adMode ? localize('com_ui_tars_users_ad_default_role') : undefined}
                showHint={false}
                onChange={(value) => set('roleId', value)}
              />
              <GroupSelect groups={groupOptions} selected={form.groupIds} onToggle={toggleGroup} />
              <p className="text-text-secondary text-xs md:col-span-2">
                {localize(
                  adMode
                    ? 'com_ui_tars_users_ad_role_hint'
                    : 'com_ui_tars_users_role_follows_group',
                )}
              </p>
            </div>

            {!adMode && (
              <div className="border-border-light flex items-center justify-between gap-4 border-t pt-5">
                <div className="min-w-0">
                  <Label htmlFor="tars-user-enabled">{localize('com_ui_tars_users_enabled')}</Label>
                  {isSelf && (
                    <p className="text-text-secondary mt-1 text-xs">
                      {localize('com_ui_tars_users_self_locked')}
                    </p>
                  )}
                </div>
                <Switch
                  id="tars-user-enabled"
                  aria-label={localize('com_ui_tars_users_enabled')}
                  checked={form.enabled}
                  disabled={isSelf}
                  onCheckedChange={(checked) => set('enabled', checked)}
                />
              </div>
            )}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={handleSave} disabled={isSaving}>
            {isSaving ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
