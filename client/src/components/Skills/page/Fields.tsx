import { Input, Textarea } from '@librechat/client';
import { Controller, useFormContext } from 'react-hook-form';
import {
  SKILL_NAME_PATTERN,
  SKILL_NAME_MAX_LENGTH,
  SKILL_DESCRIPTION_MAX_LENGTH,
} from 'librechat-data-provider';
import type { SkillValues } from './values';
import { FieldLabel } from '~/components/Workspace/Page/Field';
import Expand, { expandedNoteId } from './Expand';
import { useLocalize } from '~/hooks';

const EXPANDED_ID = 'skill-description-expanded';

/** The skill's name and the description that tells an agent when to use it. Each message
 *  shares its label's line, so a field never moves when one appears or clears. */
export default function Fields({ readOnly }: { readOnly: boolean }) {
  const localize = useLocalize();
  const {
    control,
    formState: { errors },
  } = useFormContext<SkillValues>();
  return (
    <div className="flex flex-col gap-4">
      <Controller
        name="name"
        control={control}
        rules={{
          required: localize('com_ui_skill_name_required'),
          pattern: {
            value: SKILL_NAME_PATTERN,
            message: localize('com_ui_skill_name_invalid'),
          },
          maxLength: {
            value: SKILL_NAME_MAX_LENGTH,
            message: localize('com_ui_skill_name_too_long', { 0: String(SKILL_NAME_MAX_LENGTH) }),
          },
        }}
        render={({ field }) => (
          <div className="flex min-w-0 flex-col gap-1">
            <FieldLabel
              htmlFor="skill-name"
              label={localize('com_ui_name')}
              required={true}
              error={errors.name?.message}
              errorId="skill-name-error"
            />
            <Input
              {...field}
              id="skill-name"
              type="text"
              autoComplete="off"
              readOnly={readOnly}
              placeholder={localize('com_ui_skill_name_placeholder')}
              aria-required={true}
              aria-invalid={errors.name != null}
              aria-describedby={errors.name ? 'skill-name-error' : undefined}
            />
          </div>
        )}
      />
      <Controller
        name="description"
        control={control}
        rules={{
          required: localize('com_ui_skill_description_required'),
          maxLength: {
            value: SKILL_DESCRIPTION_MAX_LENGTH,
            message: localize('com_ui_skill_description_too_long', {
              0: String(SKILL_DESCRIPTION_MAX_LENGTH),
            }),
          },
        }}
        render={({ field }) => (
          <div className="flex min-w-0 flex-col gap-1">
            {/* The button is taller than the label; the margin keeps the line as high as the
              name's. */}
            <div className="-my-1 flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <FieldLabel
                  id="skill-description-label"
                  htmlFor="skill-description"
                  label={localize('com_ui_description')}
                  required={true}
                  error={errors.description?.message}
                  errorId="skill-description-error"
                />
              </div>
              <Expand
                fieldId={EXPANDED_ID}
                labelId="skill-description-label"
                label={localize('com_ui_description')}
                required={true}
                readOnly={readOnly}
                error={errors.description?.message}
                hint={localize('com_ui_skill_description_field_hint')}
              >
                <Textarea
                  id={EXPANDED_ID}
                  variant="document"
                  value={field.value}
                  onChange={field.onChange}
                  readOnly={readOnly}
                  placeholder={localize('com_ui_skill_description_placeholder')}
                  aria-label={localize('com_ui_description')}
                  aria-required={true}
                  aria-invalid={errors.description != null}
                  aria-describedby={expandedNoteId(EXPANDED_ID)}
                  className="min-h-0 flex-1"
                />
              </Expand>
            </div>
            <Textarea
              {...field}
              id="skill-description"
              rows={3}
              readOnly={readOnly}
              placeholder={localize('com_ui_skill_description_placeholder')}
              aria-required={true}
              aria-invalid={errors.description != null}
              aria-describedby={cnDescribed(errors.description != null)}
            />
            {/* Always present, so the field never shifts: a hint that appeared only on focus
              would move everything beneath it. */}
            <p id="skill-description-hint" className="text-text-secondary text-xs">
              {localize('com_ui_skill_description_field_hint')}
            </p>
          </div>
        )}
      />
    </div>
  );
}

function cnDescribed(invalid: boolean): string {
  return invalid ? 'skill-description-error skill-description-hint' : 'skill-description-hint';
}
