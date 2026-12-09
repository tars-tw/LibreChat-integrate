import { useState, useEffect } from 'react';
import { ChevronDown, CircleCheck, CircleX } from 'lucide-react';
import {
  Input,
  Label,
  Alert,
  Button,
  Spinner,
  OGDialog,
  Textarea,
  Collapsible,
  OGDialogTemplate,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type { TTarsTeamsChannel, TTarsTeamsUrlInfo } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useSaveTarsTeamsChannelMutation, useInspectTarsTeamsUrlMutation } from '~/data-provider';
import { TEAMS_KIND_KEYS, errorMessage } from '../helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Waits for the admin to stop typing before asking pwc_tars to read the URL. */
const INSPECT_DELAY_MS = 400;

const HELP_STEPS: TranslationKeys[] = [
  'com_ui_tars_notif_teams_help_1',
  'com_ui_tars_notif_teams_help_2',
  'com_ui_tars_notif_teams_help_3',
  'com_ui_tars_notif_teams_help_4',
  'com_ui_tars_notif_teams_help_5',
];

/** How to make the workflow URL in Teams; collapsed once the admin has done it before. */
export function TeamsHelp({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="quiet" size="sm" className="-ml-2">
          <ChevronDown
            className={cn('icon-sm mr-1 transition-transform', open && 'rotate-180')}
            aria-hidden
          />
          {localize('com_ui_tars_notif_teams_help')}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="text-text-secondary list-decimal space-y-1 pt-1 pl-5 text-sm">
          {HELP_STEPS.map((key) => (
            <li key={key}>{localize(key)}</li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** What pwc_tars read from the pasted URL; the URL itself never comes back. */
function UrlInfo({ info }: { info: TTarsTeamsUrlInfo }) {
  const localize = useLocalize();
  const kindKey = TEAMS_KIND_KEYS[info.kind];
  const rows: [TranslationKeys, string][] = [
    ['com_ui_tars_notif_info_kind', kindKey != null ? localize(kindKey) : info.kind],
    ['com_ui_tars_notif_info_host', info.host],
    ['com_ui_tars_notif_info_region', info.region || info.environment || '—'],
    ['com_ui_tars_notif_info_workflow_id', info.workflow_id],
  ];

  return (
    <div className="border-border-light bg-surface-secondary space-y-1.5 rounded-lg border px-3 py-2">
      <dl className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
        {rows.map(([labelKey, value]) => (
          <div key={labelKey} className="contents">
            <dt className="text-text-tertiary">{localize(labelKey)}</dt>
            <dd className="text-text-secondary break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <p
        className={cn(
          'flex items-center gap-1 text-xs',
          info.has_signature ? 'text-status-success' : 'text-status-error',
        )}
      >
        {info.has_signature ? (
          <CircleCheck className="size-3.5" aria-hidden />
        ) : (
          <CircleX className="size-3.5" aria-hidden />
        )}
        {localize(
          info.has_signature
            ? 'com_ui_tars_notif_teams_signature_ok'
            : 'com_ui_tars_notif_teams_signature_missing',
        )}
      </p>
    </div>
  );
}

/**
 * Adds or edits a Teams destination: a name rules pick it by, and the workflow URL,
 * read back as it is pasted so a wrong or legacy URL shows before saving. On an edit
 * a blank URL keeps the stored one; a new URL has to be verified again.
 */
export default function WorkflowDialog({
  channel,
  onSaved,
  onClose,
}: {
  channel: TTarsTeamsChannel | null;
  /** `needsVerify`: the URL is new, so the card has to be sent and confirmed again. */
  onSaved: (channel: TTarsTeamsChannel, needsVerify: boolean) => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [name, setName] = useState(channel?.name ?? '');
  const [description, setDescription] = useState(channel?.description ?? '');
  const [url, setUrl] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const save = useSaveTarsTeamsChannelMutation();
  const inspect = useInspectTarsTeamsUrlMutation();
  const { mutate: inspectUrl, reset: resetInspect } = inspect;

  const trimmedUrl = url.trim();
  useEffect(() => {
    if (trimmedUrl === '') {
      resetInspect();
      return;
    }
    const timer = setTimeout(() => inspectUrl(trimmedUrl), INSPECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [trimmedUrl, inspectUrl, resetInspect]);

  const nameMissing = name.trim() === '';
  const urlMissing = channel == null && trimmedUrl === '';
  const info = inspect.data?.data;

  const submit = () => {
    if (nameMissing || urlMissing) {
      setShowErrors(true);
      return;
    }
    save.mutate(
      {
        id: channel?.id,
        data: { name: name.trim(), description: description.trim(), url: trimmedUrl },
      },
      {
        onSuccess: (reply) => {
          showToast({ message: reply.message ?? localize('com_ui_saved'), status: 'success' });
          if (reply.data != null) {
            onSaved(reply.data, trimmedUrl !== '');
          }
        },
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );
  };

  return (
    <OGDialog open onOpenChange={(open) => !open && !save.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize(
          channel == null ? 'com_ui_tars_notif_teams_add' : 'com_ui_tars_notif_teams_edit',
        )}
        showCloseButton
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 pb-2">
            <TeamsHelp defaultOpen={channel == null} />

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="tars-notif-teams-name">
                  {localize('com_ui_tars_notif_teams_name')}
                  <span className="text-status-error-strong"> *</span>
                </Label>
                <Input
                  id="tars-notif-teams-name"
                  className="mt-1"
                  placeholder={localize('com_ui_tars_notif_teams_name_placeholder')}
                  value={name}
                  aria-invalid={showErrors && nameMissing}
                  onChange={(event) => setName(event.target.value)}
                />
                {showErrors && nameMissing && (
                  <p className="text-status-error-strong mt-1 text-xs">
                    {localize('com_ui_tars_models_required')}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="tars-notif-teams-description">
                  {localize('com_ui_tars_notif_teams_description')}
                </Label>
                <Input
                  id="tars-notif-teams-description"
                  className="mt-1"
                  placeholder={localize('com_ui_tars_notif_teams_description_placeholder')}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="tars-notif-teams-url">
                {localize('com_ui_tars_notif_teams_url')}
                {channel == null && <span className="text-status-error-strong"> *</span>}
              </Label>
              <Textarea
                id="tars-notif-teams-url"
                rows={3}
                className="mt-1 break-all"
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  channel == null
                    ? 'https://…api.powerplatform.com/powerautomate/automations/direct/…&sig=…'
                    : localize('com_ui_tars_notif_teams_url_keep')
                }
                value={url}
                aria-invalid={showErrors && urlMissing}
                onChange={(event) => setUrl(event.target.value)}
              />
              <p className="text-text-secondary mt-1 text-xs">
                {localize(
                  channel == null
                    ? 'com_ui_tars_notif_teams_url_hint'
                    : 'com_ui_tars_notif_teams_url_change_hint',
                )}
              </p>
              {showErrors && urlMissing && (
                <p className="text-status-error-strong mt-1 text-xs">
                  {localize('com_ui_tars_models_required')}
                </p>
              )}
            </div>

            {inspect.isLoading && (
              <p className="text-text-secondary flex items-center gap-2 text-xs" role="status">
                <Spinner className="size-3.5" />
                {localize('com_ui_tars_notif_teams_reading')}
              </p>
            )}
            {inspect.isError && (
              <Alert variant="error">
                {errorMessage(inspect.error) ?? localize('com_ui_tars_admin_error')}
              </Alert>
            )}
            {info != null && !inspect.isLoading && <UrlInfo info={info} />}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={submit} disabled={save.isLoading}>
            {save.isLoading ? <Spinner /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
