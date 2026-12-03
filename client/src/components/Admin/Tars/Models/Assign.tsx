import { useId, useState, useEffect } from 'react';
import { Label, Button, Switch, Spinner, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { TTarsModelProfile } from 'librechat-data-provider';
import type { AssigneeRef } from '~/components/Tars/AssignDialog';
import { useTarsModelAssigneesQuery, useSaveTarsModelPermissionMutation } from '~/data-provider';
import AssignDialog from '~/components/Tars/AssignDialog';
import useFeedback from './useFeedback';
import { useLocalize } from '~/hooks';

interface ModelAssignModalProps {
  profile: TTarsModelProfile;
  onClose: () => void;
}

/** What a save is about to do that the admin should confirm first. */
type Confirming = { kind: 'open' | 'close'; principals: AssigneeRef[] };

/**
 * Sets who one model is open to: everyone, or the listed users and groups. The choice is
 * kept in LiteLLM, which enforces it. A model open to nobody can be used by administrators
 * alone, so both widening a model to everyone and closing it to everyone ask first.
 * Saving overwrites only this model. Mounts per opening.
 */
export default function ModelAssignModal({ profile, onClose }: ModelAssignModalProps) {
  const localize = useLocalize();
  const switchId = useId();
  const { notifySuccess, notifyError } = useFeedback();
  const { data: saved } = useTarsModelAssigneesQuery(profile.id);
  const [everyone, setEveryone] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);

  useEffect(() => {
    if (everyone == null && saved != null) {
      setEveryone(saved.everyone);
    }
  }, [everyone, saved]);

  const saveMutation = useSaveTarsModelPermissionMutation({
    onSuccess: () => {
      notifySuccess(localize('com_ui_tars_models_assign_saved', { name: profile.name }));
      onClose();
    },
    onError: (error: unknown) => {
      setConfirming(null);
      notifyError(error);
    },
  });

  const isOpenToAll = everyone === true;

  const submit = (principals: AssigneeRef[]) =>
    saveMutation.mutate({
      modelProfileId: profile.id,
      data: { everyone: isOpenToAll, principals },
    });

  const handleSave = (principals: AssigneeRef[]) => {
    if (isOpenToAll && saved?.everyone !== true) {
      setConfirming({ kind: 'open', principals });
      return;
    }
    if (!isOpenToAll && principals.length === 0) {
      setConfirming({ kind: 'close', principals });
      return;
    }
    submit(principals);
  };

  const isClosing = confirming?.kind === 'close';

  return (
    <>
      <AssignDialog
        title={localize('com_ui_tars_models_assign_title', { name: profile.name })}
        hint={localize('com_ui_tars_models_assign_hint')}
        emptyText={localize(
          isOpenToAll ? 'com_ui_tars_models_assigned_empty' : 'com_ui_tars_models_assigned_none',
        )}
        saved={saved?.principals}
        isSaving={saveMutation.isLoading && confirming == null}
        onSave={handleSave}
        onClose={onClose}
        header={
          <div className="border-border-light flex items-center justify-between gap-4 rounded-lg border px-3 py-2">
            <div className="space-y-0.5">
              <Label htmlFor={switchId}>{localize('com_ui_tars_models_everyone')}</Label>
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_models_everyone_hint')}
              </p>
            </div>
            <Switch
              id={switchId}
              aria-label={localize('com_ui_tars_models_everyone')}
              checked={isOpenToAll}
              disabled={everyone == null}
              onCheckedChange={setEveryone}
            />
          </div>
        }
      />

      {confirming != null && (
        <OGDialog open onOpenChange={(open) => !open && setConfirming(null)}>
          <OGDialogTemplate
            title={localize(
              isClosing
                ? 'com_ui_tars_models_close_confirm_title'
                : 'com_ui_tars_models_open_confirm_title',
            )}
            className="w-11/12 max-w-md"
            showCloseButton={true}
            main={
              <p className="text-text-secondary text-sm">
                {localize(
                  isClosing
                    ? 'com_ui_tars_models_close_confirm'
                    : 'com_ui_tars_models_open_confirm',
                  { name: profile.name },
                )}
              </p>
            }
            buttons={
              <Button
                variant="destructive"
                onClick={() => submit(confirming.principals)}
                disabled={saveMutation.isLoading}
              >
                {saveMutation.isLoading ? (
                  <Spinner />
                ) : (
                  localize(
                    isClosing
                      ? 'com_ui_tars_models_close_confirm_action'
                      : 'com_ui_tars_models_open_confirm_action',
                  )
                )}
              </Button>
            }
          />
        </OGDialog>
      )}
    </>
  );
}
