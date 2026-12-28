import { Settings2, Trash2 } from 'lucide-react';
import { IconButton, Spinner, Switch } from '@librechat/client';
import type { TFileExtensionEntry, TSaveFileExtensionsRequest } from 'librechat-data-provider';
import Pagination, { usePagination } from '../Knowledge/Pagination';
import { useLocalize } from '~/hooks';
import Hint from './Hint';

interface ExtensionTableProps {
  extensions: TFileExtensionEntry[];
  /** What is being saved right now, if anything. */
  savingRules?: TSaveFileExtensionsRequest['rules'];
  previewTokens: number;
  onToggleParse: (entry: TFileExtensionEntry, parse: boolean) => void;
  onEdit: (entry: TFileExtensionEntry) => void;
  onDelete: (entry: TFileExtensionEntry) => void;
}

export default function ExtensionTable({
  extensions,
  savingRules,
  previewTokens,
  onToggleParse,
  onEdit,
  onDelete,
}: ExtensionTableProps) {
  const localize = useLocalize();
  const paged = usePagination(extensions);

  return (
    <div className="space-y-3">
      {/* The switch's touch area is taller than the last row, which would scroll it vertically. */}
      <div className="border-border-light overflow-x-auto overflow-y-hidden rounded-lg border">
        <table className="w-full min-w-[44rem] border-collapse text-sm">
          <thead className="bg-surface-secondary">
            <tr className="text-text-secondary text-left">
              <th className="w-[16%] px-3 py-2 font-medium">
                {localize('com_ui_tars_extensions_extension')}
              </th>
              <th className="w-[36%] px-3 py-2 font-medium">
                {localize('com_ui_tars_extensions_description')}
              </th>
              <th className="px-3 py-2 font-medium">
                <div className="flex items-center gap-1">
                  {localize('com_ui_tars_extensions_parse')}
                  <Hint
                    field={localize('com_ui_tars_extensions_parse')}
                    text={localize('com_ui_tars_extensions_parse_help', {
                      tokens: previewTokens.toLocaleString(),
                    })}
                  />
                </div>
              </th>
              <th className="px-3 py-2 font-medium">
                <div className="flex items-center gap-1">
                  {localize('com_ui_tars_extensions_source')}
                  <Hint
                    field={localize('com_ui_tars_extensions_source')}
                    text={localize('com_ui_tars_extensions_source_help')}
                  />
                </div>
              </th>
              <th className="px-3 py-2 text-right font-medium">{localize('com_ui_actions')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((entry) => {
              const { extension, description, parse, source } = entry;
              const isRowSaving = savingRules?.some((rule) => rule.extension === extension);
              return (
                <tr key={extension} className="border-border-light hover:bg-surface-hover border-t">
                  <td className="max-w-0 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onEdit(entry)}
                      className="text-text-primary block w-full truncate text-left font-medium hover:underline"
                      title={`.${extension}`}
                    >
                      .{extension}
                    </button>
                  </td>
                  <td className="text-text-secondary max-w-0 px-3 py-2">
                    <span className="block truncate" title={description || undefined}>
                      {description || '—'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Switch
                        aria-label={localize('com_ui_tars_extensions_parse_named', { extension })}
                        checked={parse}
                        disabled={savingRules != null}
                        onCheckedChange={(checked) => onToggleParse(entry, checked)}
                      />
                      {isRowSaving ? (
                        <Spinner className="icon-sm" />
                      ) : (
                        <span className="text-text-secondary text-xs">
                          {localize(parse ? 'com_ui_on' : 'com_ui_off')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="text-text-secondary px-3 py-2 whitespace-nowrap">
                    {localize(
                      source === 'config'
                        ? 'com_ui_tars_extensions_source_config'
                        : 'com_ui_tars_extensions_source_admin',
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end">
                      <IconButton
                        variant="row-action"
                        size="xs"
                        shape="square"
                        label={localize('com_ui_tars_extensions_advanced', { extension })}
                        title={localize('com_ui_advanced_settings')}
                        onClick={() => onEdit(entry)}
                      >
                        <Settings2 className="text-text-secondary size-4" aria-hidden />
                      </IconButton>
                      <IconButton
                        variant="row-action"
                        size="xs"
                        shape="square"
                        label={localize('com_ui_tars_extensions_delete', { extension })}
                        title={localize('com_ui_delete')}
                        onClick={() => onDelete(entry)}
                      >
                        <Trash2 className="text-text-destructive size-4" aria-hidden />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Pagination state={paged} />
    </div>
  );
}
