import { Alert, Dropdown, Label } from '@librechat/client';
import { Ban, Users, Download, UserCheck, CornerLeftUp } from 'lucide-react';
import type {
  TPrincipal,
  TTarsDownloadMode,
  TTarsKnowledgeBase,
  TTarsPrincipalInfo,
  TTarsDownloadTargetType,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { AssigneeRef } from '~/components/Tars/AssignDialog';
import type { TranslationKeys } from '~/hooks';
import { AssigneeEditor, toAssigneeRef, withPeople } from '~/components/Tars/AssignDialog';
import { permissionPrincipalKey } from '~/components/McpSettings/McpPermissionPrincipals';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export const DOWNLOAD_MODES: TTarsDownloadMode[] = ['inherit', 'all', 'specific', 'deny'];

export const DOWNLOAD_MODE_KEYS: Record<Exclude<TTarsDownloadMode, 'inherit'>, TranslationKeys> = {
  all: 'com_ui_tars_kb_dl_mode_all',
  specific: 'com_ui_tars_kb_dl_mode_specific',
  deny: 'com_ui_tars_kb_dl_mode_deny',
};

/** The inherit option names what it follows: the agent, the knowledge base, or the group first. */
const INHERIT_LABEL_KEYS: Record<TTarsDownloadTargetType, TranslationKeys> = {
  knowledge_base: 'com_ui_tars_kb_dl_by_agent',
  file_system_association: 'com_ui_tars_kb_dl_inherit_group',
  document: 'com_ui_tars_kb_dl_inherit_document',
};

/** What the inherit option means at each level; the other modes read the same everywhere. */
const INHERIT_HINT_KEYS: Record<TTarsDownloadTargetType, TranslationKeys> = {
  knowledge_base: 'com_ui_tars_kb_dl_inherit_hint_kb',
  file_system_association: 'com_ui_tars_kb_dl_inherit_hint_group',
  document: 'com_ui_tars_kb_dl_inherit_hint_document',
};

const MODE_HINT_KEYS: Record<Exclude<TTarsDownloadMode, 'inherit'>, TranslationKeys> = {
  all: 'com_ui_tars_kb_dl_all_hint',
  specific: 'com_ui_tars_kb_dl_specific_hint',
  deny: 'com_ui_tars_kb_dl_deny_hint',
};

/** Each mode's icon and tone, shared by the option, the hint and the table chips. */
export const DOWNLOAD_MODE_LOOK: Record<
  TTarsDownloadMode,
  { icon: LucideIcon; text: string; alert: 'neutral' | 'success' | 'info' | 'error' }
> = {
  inherit: { icon: CornerLeftUp, text: 'text-text-secondary', alert: 'neutral' },
  all: { icon: Users, text: 'text-status-success', alert: 'success' },
  specific: { icon: UserCheck, text: 'text-status-info', alert: 'info' },
  deny: { icon: Ban, text: 'text-status-error', alert: 'error' },
};

/** A download setting being edited; `mode` is undefined until picked for a selection. */
export interface DownloadValue {
  mode: TTarsDownloadMode | undefined;
  /** For 指定: who is on the list, by name, disabled ones included. */
  principals: TTarsPrincipalInfo[];
  /** Checked in the people picker but not added yet; saved all the same. */
  pending: TPrincipal[];
}

export const downloadValueOf = (
  mode: TTarsDownloadMode | undefined,
  principals: TTarsPrincipalInfo[] = [],
): DownloadValue => ({ mode, principals, pending: [] });

/** Who a save sends for 指定: the list plus people checked but not added yet. */
export const downloadPrincipalsOf = (value: DownloadValue): AssigneeRef[] =>
  value.mode === 'specific' ? withPeople(value.principals, value.pending).map(toAssigneeRef) : [];

/** Whether the value can be saved: a mode picked and, for 指定, someone on the list. */
export const isDownloadValueComplete = (value: DownloadValue): boolean =>
  value.mode != null && (value.mode !== 'specific' || downloadPrincipalsOf(value).length > 0);

const keysOf = (value: DownloadValue): string[] =>
  downloadPrincipalsOf(value)
    .map((ref) => permissionPrincipalKey(ref as TTarsPrincipalInfo))
    .sort();

/** Whether saving `next` would change `saved`: the mode, or who 指定 lists. */
export const isDownloadValueChanged = (next: DownloadValue, saved: DownloadValue): boolean => {
  if (next.mode !== saved.mode) {
    return true;
  }
  return next.mode === 'specific' && keysOf(next).join('|') !== keysOf(saved).join('|');
};

/**
 * The fields of one download setting: 依上層設定 / 所有人 / 指定人員或群組 / 禁止下載, and
 * the users and groups for 指定. Shared by the knowledge-base dialog and the dataset tables.
 */
export function DownloadFields({
  idPrefix,
  targetType,
  value,
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  targetType: TTarsDownloadTargetType;
  value: DownloadValue;
  /** Takes an update, since the people picker reports an add and its cleared picks together. */
  onChange: (update: (prev: DownloadValue) => DownloadValue) => void;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const labelId = `${idPrefix}-mode-label`;
  const { mode } = value;
  let hintKey: TranslationKeys | null = null;
  if (mode === 'inherit') {
    hintKey = INHERIT_HINT_KEYS[targetType];
  } else if (mode != null) {
    hintKey = MODE_HINT_KEYS[mode];
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label id={labelId}>{localize('com_ui_tars_kb_dl_mode')}</Label>
        <Dropdown
          {...dropdownSearch}
          value={mode ?? ''}
          onChange={(next) => onChange((prev) => ({ ...prev, mode: next as TTarsDownloadMode }))}
          options={DOWNLOAD_MODES.map((option) => {
            const { icon: Icon, text } = DOWNLOAD_MODE_LOOK[option];
            return {
              value: option,
              label: localize(
                option === 'inherit' ? INHERIT_LABEL_KEYS[targetType] : DOWNLOAD_MODE_KEYS[option],
              ),
              icon: <Icon className={cn('size-4', text)} aria-hidden />,
            };
          })}
          aria-labelledby={labelId}
          placeholder={localize('com_ui_tars_kb_dl_mode_pick')}
          disabled={disabled}
          variant="field"
          sameWidth
          className="w-full"
        />
      </div>
      {mode != null && hintKey != null && (
        <Alert variant={DOWNLOAD_MODE_LOOK[mode].alert} role="note">
          {localize(hintKey)}
        </Alert>
      )}
      {mode === 'specific' && (
        <AssigneeEditor
          title={localize('com_ui_tars_kb_dl_assignees')}
          assignees={value.principals}
          onChange={(principals) => onChange((prev) => ({ ...prev, principals }))}
          onPendingChange={(pending) => onChange((prev) => ({ ...prev, pending }))}
          emptyText={localize('com_ui_tars_kb_dl_specific_empty')}
        />
      )}
    </div>
  );
}

/**
 * A knowledge base's own download setting in the list: 依 Agent 設定 when it has none,
 * which is also what its document groups and files fall back to.
 */
export function DownloadSummary({
  knowledgeBase,
  withIcon = false,
}: {
  knowledgeBase: TTarsKnowledgeBase;
  /** Cards say which setting it is with an icon; the table column already says it. */
  withIcon?: boolean;
}) {
  const localize = useLocalize();
  const mode = knowledgeBase.download_mode ?? 'inherit';
  const users = knowledgeBase.download_user_count ?? 0;
  const groups = knowledgeBase.download_user_group_count ?? 0;
  let text: string;
  if (mode === 'specific') {
    text = [
      users > 0 ? localize('com_ui_tars_kb_count_users', { 0: String(users) }) : null,
      groups > 0 ? localize('com_ui_tars_kb_count_groups', { 0: String(groups) }) : null,
    ]
      .filter((part): part is string => part != null)
      .join(' · ');
  } else if (mode === 'inherit') {
    text = localize('com_ui_tars_kb_dl_by_agent');
  } else {
    text = localize(DOWNLOAD_MODE_KEYS[mode]);
  }
  const label = localize('com_ui_tars_kb_download_tab');

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs whitespace-nowrap',
        mode === 'inherit' ? 'text-text-tertiary' : 'text-text-secondary',
        mode === 'deny' && 'text-text-destructive',
      )}
      title={`${label}：${text}`}
    >
      {withIcon && <Download className="size-3.5 shrink-0" aria-hidden />}
      {withIcon && <span className="sr-only">{label}</span>}
      {text}
    </span>
  );
}
