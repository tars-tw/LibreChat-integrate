import { useId, useState } from 'react';
import { X, AtSign } from 'lucide-react';
import { Input, Label, Button, Checkbox } from '@librechat/client';
import type {
  TPrincipal,
  TTarsPrincipalInfo,
  TTarsNotificationOption,
  TTarsNotificationDynamicMember,
} from 'librechat-data-provider';
import DynamicMembers, { DYNAMIC_DEFINITION_KEYS } from './Members';
import { AssigneeEditor } from '~/components/Tars/AssignDialog';
import { RequiredMark } from './fields';
import { useLocalize } from '~/hooks';
import { isEmail } from './form';

/** Addresses typed or pasted together: commas, semicolons, spaces and new lines all split. */
const splitAddresses = (text: string): string[] =>
  text
    .split(/[\s,;，；]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** Mail addresses outside the directory; only admins may add them (pwc_tars checks). */
function ExternalEmails({
  emails,
  onChange,
}: {
  emails: string[];
  onChange: (emails: string[]) => void;
}) {
  const localize = useLocalize();
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);

  const add = () => {
    const parts = splitAddresses(draft);
    if (parts.length === 0) {
      return;
    }
    const known = new Set(emails.map((email) => email.toLowerCase()));
    const bad = parts.filter((part) => !isEmail(part));
    const good = parts.filter((part) => {
      const key = part.toLowerCase();
      if (!isEmail(part) || known.has(key)) {
        return false;
      }
      known.add(key);
      return true;
    });
    if (good.length > 0) {
      onChange([...emails, ...good]);
    }
    setInvalid(bad);
    setDraft(bad.join(', '));
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{localize('com_ui_tars_notif_rule_external')}</Label>
      <p className="text-text-secondary text-xs">
        {localize('com_ui_tars_notif_rule_external_hint')}
      </p>
      <div className="flex gap-2">
        <Input
          id={inputId}
          value={draft}
          placeholder="someone@example.com"
          autoComplete="off"
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid([]);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          onBlur={add}
        />
        <Button variant="outline" onClick={add} disabled={draft.trim() === ''}>
          {localize('com_ui_tars_notif_rule_external_add')}
        </Button>
      </div>
      {invalid.length > 0 && (
        <p className="text-status-error-strong text-xs">
          {localize('com_ui_tars_notif_rule_external_invalid', { 0: invalid.join('、') })}
        </p>
      )}
      {emails.length > 0 && (
        <ul
          className="flex flex-wrap gap-2"
          aria-label={localize('com_ui_tars_notif_rule_external')}
        >
          {emails.map((email) => (
            <li
              key={email}
              className="border-border-light bg-surface-secondary text-text-primary flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-sm"
            >
              <AtSign className="text-text-tertiary size-3.5" aria-hidden />
              <span className="break-all">{email}</span>
              <button
                type="button"
                className="text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:ring-focus-control rounded-full p-0.5 focus-visible:ring-2 focus-visible:outline-none"
                aria-label={localize('com_ui_tars_notif_rule_external_remove', { 0: email })}
                onClick={() => onChange(emails.filter((entry) => entry !== email))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Outside addresses an admin put on the rule, shown to someone who cannot change them. */
function KeptEmails({ emails }: { emails: string[] }) {
  const localize = useLocalize();
  if (emails.length === 0) {
    return null;
  }
  return (
    <p className="text-text-secondary text-xs">
      {localize('com_ui_tars_notif_rule_external_kept', {
        0: String(emails.length),
        1: emails.join('、'),
      })}
    </p>
  );
}

/**
 * Who receives the mail: people the event names for each run (a knowledge base's
 * managers, the schedule's creator), users and groups from the directory, and outside
 * addresses. pwc_tars expands groups and mails each address once.
 *
 * Under each of the event's options goes who it stands for right now when the caller
 * knows (`dynamicMembers`, a schedule's dialogs), else what it means.
 */
export default function RecipientsEditor({
  dynamicOptions,
  dynamic,
  onDynamicChange,
  dynamicMembers,
  people,
  onPeopleChange,
  onPendingChange,
  emails,
  onEmailsChange,
  canEditEmails = true,
}: {
  dynamicOptions: TTarsNotificationOption[];
  dynamic: string[];
  onDynamicChange: (ids: string[]) => void;
  dynamicMembers?: Record<string, TTarsNotificationDynamicMember[]>;
  people: TTarsPrincipalInfo[];
  onPeopleChange: (people: TTarsPrincipalInfo[]) => void;
  onPendingChange: (people: TPrincipal[]) => void;
  emails: string[];
  onEmailsChange: (emails: string[]) => void;
  /** Off for anyone but an admin: pwc_tars keeps the addresses already there and refuses new ones. */
  canEditEmails?: boolean;
}) {
  const localize = useLocalize();
  const dynamicId = useId();

  const toggleDynamic = (value: string, checked: boolean) =>
    onDynamicChange(
      checked
        ? [...dynamic.filter((id) => id !== value), value]
        : dynamic.filter((id) => id !== value),
    );

  return (
    <div className="space-y-5">
      <div>
        <p className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_notif_rule_recipients')}
          <RequiredMark />
        </p>
        <p className="text-text-secondary text-xs">
          {localize('com_ui_tars_notif_rule_recipients_hint')}
        </p>
      </div>
      {dynamicOptions.length > 0 && (
        <fieldset className="space-y-2" aria-describedby={`${dynamicId}-hint`}>
          <legend className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_notif_rule_dynamic')}
          </legend>
          <p id={`${dynamicId}-hint`} className="text-text-secondary text-xs">
            {localize('com_ui_tars_notif_rule_dynamic_hint')}
          </p>
          <div className="space-y-2">
            {dynamicOptions.map((option) => {
              const id = `${dynamicId}-${option.value}`;
              const members = dynamicMembers?.[option.value];
              const definition = DYNAMIC_DEFINITION_KEYS[option.value];
              const detail =
                members != null ? (
                  <DynamicMembers members={members} />
                ) : (
                  definition && localize(definition)
                );
              const described = detail != null;
              return (
                <div key={option.value} className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      aria-labelledby={`${id}-label`}
                      aria-describedby={described ? `${id}-detail` : undefined}
                      checked={dynamic.includes(option.value)}
                      onCheckedChange={(checked) => toggleDynamic(option.value, checked === true)}
                    />
                    <Label id={`${id}-label`} htmlFor={id}>
                      {option.label}
                    </Label>
                  </div>
                  {described && (
                    <p id={`${id}-detail`} className="text-text-secondary pl-6 text-xs">
                      {detail}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      <AssigneeEditor
        title={localize('com_ui_tars_notif_rule_people')}
        assignees={people}
        onChange={onPeopleChange}
        onPendingChange={onPendingChange}
        emptyText={localize('com_ui_tars_notif_rule_people_empty')}
      />

      {canEditEmails ? (
        <ExternalEmails emails={emails} onChange={onEmailsChange} />
      ) : (
        <KeptEmails emails={emails} />
      )}
    </div>
  );
}
