import { useTranslation } from 'react-i18next';
import { Input, Label, Switch } from '@librechat/client';
import { UNLIMITED } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * A token ceiling, held as the raw string pwc_tars will receive. `-1` is its
 * "no ceiling" sentinel, so the unlimited state is a real value the operator
 * picks rather than an empty field — an empty ceiling means *unset*, which
 * makes enforcement fall through to the next rule instead.
 */
export const isUnlimitedField = (value: string): boolean => value.trim() === String(UNLIMITED);

export const toLimitField = (value: number | null | undefined): string =>
  value == null ? '' : String(value);

/** The payload value, or null when the operator left the ceiling unset. */
export const fromLimitField = (value: string): number | null =>
  value.trim() === '' ? null : Number(value);

/** A ceiling is usable when it is unlimited or a positive number, as pwc_tars requires. */
export const isValidLimitField = (value: string): boolean => {
  if (isUnlimitedField(value)) {
    return true;
  }
  const parsed = Number(value);
  return value.trim() !== '' && Number.isFinite(parsed) && parsed > 0;
};

/** A ceiling as people say it (`約 300 萬`), or null when the field holds no number. */
export const readableLimit = (value: string, locale?: string): string | null => {
  const parsed = Number(value);
  if (value.trim() === '' || !Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
    parsed,
  );
};

/**
 * A token ceiling: a number field with its unit, a reading of it in words, and
 * a switch for "no ceiling" beside the label. Switching it on stores pwc_tars's
 * `-1` and locks the field; switching it off leaves the field empty to fill.
 */
export default function LimitInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const unlimited = isUnlimitedField(value);
  const readable = unlimited ? null : readableLimit(value, i18n.language);
  const switchId = `${id}-unlimited`;
  let hint = '';
  if (unlimited) {
    hint = localize('com_ui_tars_quota_unlimited_hint');
  } else if (readable != null) {
    hint = localize('com_ui_tars_quota_limit_reading', { 0: readable });
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="flex items-center gap-2">
          <Switch
            id={switchId}
            aria-labelledby={`${switchId}-label`}
            checked={unlimited}
            onCheckedChange={(checked) => onChange(checked ? String(UNLIMITED) : '')}
          />
          <label
            id={`${switchId}-label`}
            htmlFor={switchId}
            className="text-text-secondary cursor-pointer text-xs whitespace-nowrap"
          >
            {localize('com_ui_tars_quota_no_ceiling')}
          </label>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type={unlimited ? 'text' : 'number'}
          min="1"
          disabled={unlimited}
          value={unlimited ? localize('com_ui_tars_quota_unlimited') : value}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={`${id}-hint`}
          className="min-w-0 flex-1"
        />
        <span aria-hidden="true" className="text-text-secondary shrink-0 text-xs">
          {localize('com_ui_tars_quota_token_unit')}
        </span>
      </div>
      <p id={`${id}-hint`} className="text-text-secondary min-h-4 text-xs">
        {hint}
      </p>
    </div>
  );
}
