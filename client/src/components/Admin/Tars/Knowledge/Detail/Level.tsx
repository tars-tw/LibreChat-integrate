import { useId, useState } from 'react';
import { Shield, ShieldOff } from 'lucide-react';
import {
  Alert,
  Button,
  Chip,
  Dropdown,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsDatasetLevelInput, TTarsDataSecurityLevel } from 'librechat-data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useSetTarsDatasetLevelMutation } from '~/data-provider';
import { relayedError } from '../helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** `Dropdown` treats `''` as nothing selected, so "no level" needs a value of its own. */
const NO_LEVEL = '__none__';

/** One tone per rank, highest first, so the top levels never share a color. */
const LEVEL_TONES = ['error', 'warning', 'info', 'merged'] as const;

type LevelTone = (typeof LEVEL_TONES)[number] | 'neutral';

const levelTone = (index: number): LevelTone =>
  index >= 0 && index < LEVEL_TONES.length ? LEVEL_TONES[index] : 'neutral';

/** Each tone's ink for the option icon, and the notice it reads as in the dialog. */
const TONE_LOOK: Record<
  LevelTone,
  { text: string; alert: 'error' | 'warning' | 'info' | 'neutral' }
> = {
  error: { text: 'text-status-error', alert: 'error' },
  warning: { text: 'text-status-warning', alert: 'warning' },
  info: { text: 'text-status-info', alert: 'info' },
  merged: { text: 'text-brand-purple', alert: 'neutral' },
  neutral: { text: 'text-status-neutral', alert: 'neutral' },
};

/** A dataset's level; `levels` arrive highest first, each rank in its own tone. */
export function LevelChip({
  levels,
  levelId,
}: {
  levels: TTarsDataSecurityLevel[];
  levelId?: string | null;
}) {
  if (levelId == null) {
    return <span className="text-text-secondary">—</span>;
  }
  const index = levels.findIndex((level) => level.id === levelId);
  return (
    <Chip tone={levelTone(index)}>
      <span className="whitespace-nowrap">{levels[index]?.name ?? levelId}</span>
    </Chip>
  );
}

/** Pick a level or none. `undefined` shows the placeholder, so nothing is chosen by default. */
export function LevelSelect({
  labelId,
  levels,
  value,
  onChange,
  placeholder,
}: {
  labelId: string;
  levels: TTarsDataSecurityLevel[];
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  placeholder?: string;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();

  return (
    <Dropdown
      {...dropdownSearch}
      value={value === undefined ? '' : (value ?? NO_LEVEL)}
      onChange={(next) => onChange(next === NO_LEVEL ? null : next)}
      options={[
        {
          value: NO_LEVEL,
          label: localize('com_ui_tars_kb_level_none'),
          icon: <ShieldOff className="text-text-secondary size-4" aria-hidden />,
        },
        ...levels.map((level, index) => ({
          value: level.id,
          label: level.name,
          icon: <Shield className={cn('size-4', TONE_LOOK[levelTone(index)].text)} aria-hidden />,
        })),
      ]}
      aria-labelledby={labelId}
      placeholder={placeholder}
      variant="field"
      sameWidth
      className="w-full"
    />
  );
}

/**
 * Sets the level of one dataset or a selection. A selection passes no `currentLevelId`:
 * its rows may differ, so nothing is preselected and clearing them must be picked.
 */
export default function LevelDialog({
  knowledgeBaseId,
  levels,
  name,
  targets,
  currentLevelId,
  note,
  onSaved,
  onClose,
}: {
  knowledgeBaseId: string;
  levels: TTarsDataSecurityLevel[];
  /** What is being changed: a dataset's name or how many are selected. */
  name: string;
  targets: Omit<TTarsDatasetLevelInput, 'dataSecurityLevelId'>;
  currentLevelId?: string | null;
  /** An extra consequence worth spelling out, shown in a bordered block. */
  note?: string;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const labelId = useId();
  const [value, setValue] = useState<string | null | undefined>(currentLevelId);

  const setLevelMutation = useSetTarsDatasetLevelMutation(knowledgeBaseId, {
    onSuccess: ({ result }) => {
      showToast({
        message:
          result.file_system_count > 0
            ? localize('com_ui_tars_kb_level_group_saved', {
                0: String(result.inherited_document_count),
              })
            : localize('com_ui_tars_kb_level_saved'),
        status: 'success',
      });
      onSaved?.();
      onClose();
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const canSave = value !== undefined && value !== currentLevelId && !setLevelMutation.isLoading;

  /** What the picked level means, in its own color; 不設定 says who reads unlabeled data. */
  const pickedIndex = value == null ? -1 : levels.findIndex((level) => level.id === value);
  const picked = pickedIndex >= 0 ? levels[pickedIndex] : undefined;
  let hint: { text: string; variant: 'error' | 'warning' | 'info' | 'neutral' } | null = null;
  if (value === null) {
    hint = { text: localize('com_ui_tars_kb_level_none_hint'), variant: 'neutral' };
  } else if (picked?.description) {
    hint = { text: picked.description, variant: TONE_LOOK[levelTone(pickedIndex)].alert };
  }

  return (
    <OGDialog open onOpenChange={(open) => !open && !setLevelMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_level_set')}
        className="w-11/12 max-w-xl overflow-visible"
        mainClassName="min-w-0"
        showCloseButton={true}
        main={
          <div className="space-y-4">
            <p className="bg-surface-secondary text-text-primary rounded-lg px-3 py-2 text-sm break-words">
              {name}
            </p>
            <div className="space-y-1.5">
              <Label id={labelId}>{localize('com_ui_tars_kb_level')}</Label>
              <LevelSelect
                labelId={labelId}
                levels={levels}
                value={value}
                onChange={setValue}
                placeholder={localize('com_ui_tars_kb_level_pick')}
              />
            </div>
            {hint != null && (
              <Alert variant={hint.variant} role="note">
                {hint.text}
              </Alert>
            )}
            {note != null && (
              <Alert variant="warning" role="note">
                {note}
              </Alert>
            )}
          </div>
        }
        buttons={
          <Button
            variant="submit"
            disabled={!canSave}
            onClick={() =>
              setLevelMutation.mutate({ ...targets, dataSecurityLevelId: value ?? null })
            }
          >
            {setLevelMutation.isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
