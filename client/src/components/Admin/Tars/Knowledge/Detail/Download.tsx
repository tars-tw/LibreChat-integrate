import { useCallback, useId, useMemo, useState } from 'react';
import {
  Chip,
  Alert,
  Button,
  Spinner,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsDownloadMode,
  TTarsDownloadSetting,
  TTarsDownloadTargetType,
} from 'librechat-data-provider';
import type { DownloadValue } from '../Download';
import {
  DownloadFields,
  downloadValueOf,
  DOWNLOAD_MODE_LOOK,
  downloadPrincipalsOf,
  isDownloadValueChanged,
  isDownloadValueComplete,
} from '../Download';
import { useSaveTarsKnowledgeBaseDownloadPermissionsMutation } from '~/data-provider';
import { relayedError } from '../helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type StoredMode = TTarsDownloadSetting['mode'];

/** A knowledge base's download settings by where they sit; what is missing follows above. */
export interface DownloadSettings {
  /** False until the settings are read, so nothing claims a level follows the agent too soon. */
  loaded: boolean;
  knowledgeBase?: TTarsDownloadSetting;
  groups: ReadonlyMap<string, TTarsDownloadSetting>;
  documents: ReadonlyMap<string, TTarsDownloadSetting>;
}

export function downloadSettingsOf(settings: TTarsDownloadSetting[] | undefined): DownloadSettings {
  const groups = new Map<string, TTarsDownloadSetting>();
  const documents = new Map<string, TTarsDownloadSetting>();
  let knowledgeBase: TTarsDownloadSetting | undefined;
  for (const setting of settings ?? []) {
    if (setting.target_type === 'knowledge_base') {
      knowledgeBase = setting;
    } else if (setting.target_type === 'file_system_association') {
      groups.set(setting.target_id, setting);
    } else {
      documents.set(setting.target_id, setting);
    }
  }
  return { loaded: settings != null, knowledgeBase, groups, documents };
}

/** Where a target with no setting of its own takes it from. */
type InheritedFrom = 'file_system_association' | 'knowledge_base' | 'agent';

/** The setting above a group or a document, and the level it sits on. */
export function inheritedDownload(
  settings: DownloadSettings,
  groupId?: string | null,
): { setting?: TTarsDownloadSetting; from: InheritedFrom } {
  const group = groupId ? settings.groups.get(groupId) : undefined;
  if (group) {
    return { setting: group, from: 'file_system_association' };
  }
  if (settings.knowledgeBase) {
    return { setting: settings.knowledgeBase, from: 'knowledge_base' };
  }
  return { from: 'agent' };
}

const TONES: Record<StoredMode, 'success' | 'info' | 'error'> = {
  all: 'success',
  specific: 'info',
  deny: 'error',
};

const FROM_KEYS = {
  file_system_association: 'com_ui_tars_kb_dl_from_group',
  knowledge_base: 'com_ui_tars_kb_dl_from_kb',
} as const;

function useModeLabel() {
  const localize = useLocalize();
  return useCallback(
    (setting: TTarsDownloadSetting) => {
      if (setting.mode === 'specific') {
        return localize('com_ui_tars_kb_dl_short_specific', {
          0: String(setting.principals.length),
        });
      }
      return localize(
        setting.mode === 'all' ? 'com_ui_tars_kb_dl_short_all' : 'com_ui_tars_kb_dl_short_deny',
      );
    },
    [localize],
  );
}

/**
 * A row's download setting: its own as a chip, or, muted, the one it follows and from
 * where (跟隨文檔群組／跟隨知識庫／依 Agent 設定).
 */
export function DownloadChip({
  settings,
  own,
  groupId,
}: {
  settings: DownloadSettings;
  own?: TTarsDownloadSetting;
  /** A document's group, which it follows before the knowledge base. */
  groupId?: string | null;
}) {
  const localize = useLocalize();
  const modeLabel = useModeLabel();
  if (!settings.loaded) {
    return <span className="text-text-secondary">—</span>;
  }
  if (own) {
    const names = own.principals.map((p) => p.name || p.principal_id).join('、');
    const Icon = DOWNLOAD_MODE_LOOK[own.mode].icon;
    return (
      <Chip tone={TONES[own.mode]} title={names || undefined}>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <Icon className="size-3.5 shrink-0" aria-hidden />
          {modeLabel(own)}
        </span>
      </Chip>
    );
  }
  const { setting, from } = inheritedDownload(settings, groupId);
  const text =
    setting == null
      ? localize('com_ui_tars_kb_dl_by_agent')
      : localize(FROM_KEYS[from as keyof typeof FROM_KEYS], { 0: modeLabel(setting) });
  return <span className="text-text-tertiary text-xs whitespace-nowrap">{text}</span>;
}

/**
 * Sets the download setting of one group or file, or of a selection. A selection passes
 * no `current`: its rows may differ, so nothing is preselected.
 */
export default function DownloadDialog({
  knowledgeBaseId,
  targetType,
  targetIds,
  name,
  current,
  note,
  onSaved,
  onClose,
}: {
  knowledgeBaseId: string;
  targetType: Exclude<TTarsDownloadTargetType, 'knowledge_base'>;
  targetIds: string[];
  /** What is being changed: a dataset's name or how many are selected. */
  name: string;
  /** The row's own setting, `null` when it has none; omitted for a selection. */
  current?: TTarsDownloadSetting | null;
  note?: string;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const idPrefix = useId();
  const { showToast } = useToastContext();
  const initial = useMemo<DownloadValue>(
    () =>
      current === undefined
        ? downloadValueOf(undefined)
        : downloadValueOf(current?.mode ?? 'inherit', current?.principals),
    [current],
  );
  const [value, setValue] = useState<DownloadValue>(initial);

  const saveMutation = useSaveTarsKnowledgeBaseDownloadPermissionsMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_dl_saved'), status: 'success' });
      onSaved?.();
      onClose();
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const changed = current === undefined || isDownloadValueChanged(value, initial);
  const canSave = isDownloadValueComplete(value) && changed && !saveMutation.isLoading;

  const save = () => {
    const mode = value.mode as TTarsDownloadMode;
    saveMutation.mutate({
      knowledgeBaseId,
      data: {
        targetType,
        targetIds,
        mode,
        principals: downloadPrincipalsOf(value),
      },
    });
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && !saveMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_dl_set')}
        /**
         * 指定 brings the people picker and its list, so the dialog widens and scrolls
         * between title and buttons as the assign dialog does; otherwise nothing scrolls,
         * so the mode list may hang past the dialog's edge.
         */
        className={cn(
          'w-11/12',
          value.mode === 'specific'
            ? 'flex max-h-[90dvh] flex-col overflow-hidden md:max-w-4xl'
            : 'max-w-xl overflow-visible',
        )}
        mainClassName={cn('min-w-0', value.mode === 'specific' && 'min-h-0 flex-1 overflow-y-auto')}
        showCloseButton={true}
        main={
          <div className="space-y-4 pr-1">
            <p className="bg-surface-secondary text-text-primary rounded-lg px-3 py-2 text-sm break-words">
              {name}
            </p>
            <DownloadFields
              idPrefix={idPrefix}
              targetType={targetType}
              value={value}
              onChange={setValue}
              disabled={saveMutation.isLoading}
            />
            {note != null && (
              <Alert variant="neutral" role="note">
                {note}
              </Alert>
            )}
          </div>
        }
        buttons={
          <Button variant="submit" disabled={!canSave} onClick={save}>
            {saveMutation.isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
