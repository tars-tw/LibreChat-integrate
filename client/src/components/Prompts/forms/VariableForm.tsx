import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { MATH_REMARK } from '@librechat/chat/components';
import { replaceSpecialVars } from 'librechat-data-provider';
import { TextareaAutosize, InputCombobox, Button } from '@librechat/client';
import { useForm, useFieldArray, Controller, useWatch } from 'react-hook-form';
import type { TPromptGroup } from 'librechat-data-provider';
import type { PromptVariable } from '~/utils';
import {
  PROMPT_HIGHLIGHT,
  toRehypePlugins,
  useRehypeModules,
} from '~/components/Chat/Messages/Content/rehype';
import { codeNoExecutionExpanded } from '~/components/Chat/Messages/Content/MarkdownComponents';
import { cn, defaultTextProps, fillPromptFields, extractPromptFields } from '~/utils';
import { useAuthContext, useLocalize, useSubmitMessage } from '~/hooks';
import useEnterSubmit from '~/hooks/Input/useEnterSubmit';
import { useRecordPromptUsage } from '~/data-provider';
import { PromptVariableGfm } from '../editor/Markdown';

type FormValues = {
  fields: { variable: string; value: string; config: PromptVariable }[];
};

/**
 * Variable Format Guide:
 *
 * Variables in prompts should be enclosed in double curly braces: {{variable}}
 *
 * Simple text input:
 * {{variable_name}}
 *
 * Dropdown select with predefined options:
 * {{variable_name:option1|option2|option3}}
 *
 * All dropdown selects allow custom input in addition to predefined options.
 * A variable left empty is removed from the text. Special variables
 * ({{current_date}} and friends) are filled in automatically.
 *
 * Examples:
 * {{name}} - Simple text input for a name
 * {{tone:formal|casual|business casual}} - Dropdown for tone selection with custom input option
 *
 * Note: The order of variables in the prompt will be preserved in the input form.
 */

export default function VariableForm({
  group,
  onClose,
  promptText,
  enterToSend,
}: {
  group: TPromptGroup;
  onClose: () => void;
  /** Resolved prompt text; falls back to the production prompt when absent. */
  promptText?: string;
  enterToSend: boolean;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();

  const mainText = useMemo(() => {
    const initialText = promptText ?? group.productionPrompt?.prompt ?? '';
    return replaceSpecialVars({ text: initialText, user });
  }, [promptText, group.productionPrompt?.prompt, user]);

  const promptFields = useMemo(() => extractPromptFields(mainText), [mainText]);

  const { submitPrompt } = useSubmitMessage();
  const recordUsage = useRecordPromptUsage();
  const handleKeyDown = useEnterSubmit(enterToSend);
  const { control, handleSubmit } = useForm<FormValues>({
    defaultValues: {
      fields: promptFields.map((config) => ({
        variable: config.token,
        value: '',
        config,
      })),
    },
  });

  const { fields } = useFieldArray({
    control,
    name: 'fields',
  });

  const fieldValues = useWatch({
    control,
    name: 'fields',
  });

  /* The preview renders the template with the entered values, so the plugins load for what it
     shows: math typed into a variable needs KaTeX even when the template has none. */
  const previewText = promptFields.reduce((text, { token }, index) => {
    const fieldValue = fieldValues[index]?.value as string | undefined;
    if (!fieldValue || fieldValue === token) {
      return text;
    }
    /* A replacer function, so `$$`, `$&` and the like in the value stay literal. */
    return text.replaceAll(token, () => `**${fieldValue}**`);
  }, mainText);
  const rehypeModules = useRehypeModules(previewText);

  if (!promptFields.length) {
    return null;
  }

  const onSubmit = (data: FormValues) => {
    const text = fillPromptFields(
      mainText,
      data.fields.map(({ variable, value }) => ({ token: variable, value })),
    );
    submitPrompt(text);
    if (group._id) {
      recordUsage.mutate(group._id);
    }
    onClose();
  };

  return (
    <div className="mx-auto p-1 md:container">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="bg-surface-tertiary text-text-secondary mb-6 max-h-screen max-w-[80vw] overflow-auto rounded-md p-4 sm:max-w-full md:max-h-96">
          <ReactMarkdown
            /** @ts-ignore */
            remarkPlugins={MATH_REMARK}
            /** @ts-ignore */
            rehypePlugins={toRehypePlugins(rehypeModules, PROMPT_HIGHLIGHT)}
            /** @ts-ignore */
            components={{ code: codeNoExecutionExpanded, p: PromptVariableGfm }}
            className="markdown prose light my-1 max-h-[50vh] max-w-full break-words"
          >
            {previewText}
          </ReactMarkdown>
        </div>
        <div className="space-y-4">
          {fields.map((field, index) => (
            <div key={field.id} className="relative flex flex-col space-y-2">
              <Controller
                name={`fields.${index}.value`}
                control={control}
                render={({ field: { onChange, onBlur, value, ref } }) => {
                  if (field.config.kind === 'select') {
                    return (
                      <InputCombobox
                        options={field.config.options}
                        placeholder={field.config.name}
                        className={cn(
                          defaultTextProps,
                          'focus:bg-surface-tertiary mb-1 rounded px-3 py-2',
                        )}
                        value={value}
                        onChange={onChange}
                        onBlur={onBlur}
                        aria-label={field.config.name}
                      />
                    );
                  }

                  return (
                    <>
                      <TextareaAutosize
                        ref={ref}
                        value={value}
                        onChange={onChange}
                        onBlur={onBlur}
                        onKeyDown={handleKeyDown}
                        id={`fields.${index}.value`}
                        className={cn(
                          defaultTextProps,
                          'peer focus:bg-surface-tertiary rounded px-3 py-2',
                        )}
                        placeholder=""
                        maxRows={8}
                        aria-label={field.config.name}
                      />
                      <label
                        htmlFor={`fields.${index}.value`}
                        className="text-text-secondary peer-focus:text-text-primary dir-rtl:origin-top-right dir-rtl:peer-focus:translate-x-2 dir-rtl:peer-[:not(:placeholder-shown)]:translate-x-2 duration-theme-normal transition-float-label absolute inset-s-3 top-0 origin-top-left text-sm ease-out peer-focus:-translate-x-2 peer-focus:-translate-y-6 peer-focus:scale-85 peer-[:not(:placeholder-shown)]:-translate-x-2 peer-[:not(:placeholder-shown)]:-translate-y-6 peer-[:not(:placeholder-shown)]:scale-85 motion-reduce:transition-none"
                      >
                        {field.config.name}
                      </label>
                    </>
                  );
                }}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="submit" aria-label={localize('com_ui_submit')}>
            {localize('com_ui_submit')}
          </Button>
        </div>
      </form>
    </div>
  );
}
