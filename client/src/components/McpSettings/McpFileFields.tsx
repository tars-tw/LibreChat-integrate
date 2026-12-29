import { useId, useState } from 'react';
import { ChevronDown, Paperclip } from 'lucide-react';
import { Dropdown, useToastContext } from '@librechat/client';
import type { TTarsMcpFileField } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useUpdateTarsMcpFileFieldsMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type FileFieldMode = TTarsMcpFileField['mode'];

const MODE_LABELS: Record<FileFieldMode, TranslationKeys> = {
  auto: 'com_ui_tars_mcp_file_field_auto',
  base64: 'com_ui_tars_mcp_file_field_base64',
  data_uri: 'com_ui_tars_mcp_file_field_data_uri',
  none: 'com_ui_tars_mcp_file_field_none',
};
const MODES = Object.keys(MODE_LABELS) as FileFieldMode[];

/** An admin's choice settles it; otherwise the server read the tool's own definition. */
const takesFile = ({ mode, takes_file }: TTarsMcpFileField) =>
  mode === 'auto' ? takes_file : mode !== 'none';

/**
 * Which text fields of an external server's tool a chat attachment may go into. Its definition
 * rarely says so in a way that can be read, so an admin settles the ones left out.
 */
export default function McpFileFields({
  serverId,
  toolName,
  fields,
}: {
  serverId: string;
  toolName: string;
  fields?: TTarsMcpFileField[];
}) {
  const localize = useLocalize();
  const listId = useId();
  const { showToast } = useToastContext();
  const [expanded, setExpanded] = useState(false);
  const update = useUpdateTarsMcpFileFieldsMutation(serverId, {
    onError: (error) =>
      showToast({ message: (error as Error)?.message ?? 'Error', status: 'error' }),
  });

  if (!fields || fields.length === 0) {
    return null;
  }

  const saving = update.isLoading ? update.variables?.fields : undefined;
  const shown = fields.map((field) => ({
    ...field,
    mode: saving?.find(({ path }) => path === field.path)?.mode ?? field.mode,
  }));

  return (
    <div className="mt-1.5">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded((current) => !current)}
        className="text-text-secondary hover:text-text-primary flex items-center gap-1 rounded text-xs"
      >
        <Paperclip className="size-3.5" aria-hidden="true" />
        {localize('com_ui_tars_mcp_file_fields', { count: shown.filter(takesFile).length })}
        <ChevronDown
          className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {expanded && (
        <div id={listId} className="mt-2 space-y-2">
          <p className="text-text-secondary text-xs">
            {localize('com_ui_tars_mcp_file_fields_hint')}
          </p>
          <ul className="max-w-2xl space-y-2">
            {shown.map((field) => (
              <li key={field.path} className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <code className="text-text-primary min-w-0 truncate text-xs" title={field.path}>
                      {field.path}
                    </code>
                    {takesFile(field) && (
                      <span className="bg-surface-tertiary text-text-secondary shrink-0 rounded px-1.5 py-0.5 text-xs">
                        {localize('com_ui_tars_mcp_file_field_sends')}
                      </span>
                    )}
                  </div>
                  {field.description != null && field.description !== '' && (
                    <p className="text-text-secondary truncate text-xs" title={field.description}>
                      {field.description}
                    </p>
                  )}
                </div>
                <Dropdown
                  variant="field"
                  className="w-44 shrink-0"
                  value={field.mode}
                  disabled={update.isLoading}
                  ariaLabel={localize('com_ui_tars_mcp_file_field_mode', { name: field.path })}
                  options={MODES.map((mode) => ({
                    value: mode,
                    label: localize(MODE_LABELS[mode]),
                  }))}
                  onChange={(mode) =>
                    update.mutate({
                      tool_name: toolName,
                      fields: [{ path: field.path, mode: mode as FileFieldMode }],
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
