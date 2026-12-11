import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import {
  Button,
  Collapsible,
  FilterInput,
  CollapsibleContent,
  CollapsibleTrigger,
  disclosureChevronVariants,
} from '@librechat/client';
import type { HeldItem } from './draft';
import { isEdited, isTooLong, matchesQuery } from './draft';
import InlineText, { keepInlineFocus } from './Inline';
import { Highlight } from '~/components/ui';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface HeldProps {
  items: readonly HeldItem[];
  /** Whether held lines may be edited and removed, which the UPDATE permission decides. */
  editable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Lines typed above, which a held line repeating one is marked with. */
  typed: ReadonlySet<string>;
  heldLong: ReadonlySet<string>;
  summary: string;
  onEdit: (id: number, text: string) => void;
  onRemove: (id: number) => void;
  onRestore: (id: number) => void;
}

export default function Held({
  items,
  editable,
  open,
  onOpenChange,
  query,
  onQueryChange,
  typed,
  heldLong,
  summary,
  onEdit,
  onRemove,
  onRestore,
}: HeldProps) {
  const localize = useLocalize();
  const [editingId, setEditingId] = useState<number | null>(null);
  const canSearch = items.length > 1;
  const searching = canSearch && query.trim() !== '';
  const highlight = searching ? query : '';
  /** Ignore any hidden query when search is unrendered, and keep the row being edited visible. */
  const shown = searching
    ? items.filter((item) => item.id === editingId || matchesQuery(item, query))
    : items;

  const metaOf = (item: HeldItem) => {
    if (item.removed) {
      return { danger: false, text: localize('com_ui_tars_memory_profile_removing') };
    }
    if (!isEdited(item)) {
      return typed.has(item.original)
        ? { danger: false, text: localize('com_ui_tars_memory_profile_also_new') }
        : null;
    }
    const long = item.lines.find((line) => isTooLong(line, heldLong));
    if (long != null) {
      return {
        danger: true,
        text: localize('com_ui_tars_memory_profile_too_long', {
          count: long.length,
          max: TARS_MEMORY_LIMITS.profileMaxItemChars,
        }),
      };
    }
    return {
      danger: false,
      text:
        item.lines.length > 1
          ? localize('com_ui_tars_memory_profile_editing_split', { count: item.lines.length })
          : localize('com_ui_tars_memory_profile_editing'),
    };
  };

  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <div className="border-border-light rounded-lg border">
        <CollapsibleTrigger appearance="disclosure" className="w-full">
          <span className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <span className="text-text-primary font-medium">
              {localize('com_ui_tars_memory_profile_held')}
            </span>
            <span className="flex items-center gap-2">
              <span className="text-text-secondary text-xs">{summary}</span>
              <ChevronDown
                className={cn('size-4', disclosureChevronVariants({ expanded: open }))}
                aria-hidden="true"
              />
            </span>
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent motion="height" className="overflow-hidden">
          <div className="space-y-2 px-3 pb-3">
            {canSearch && (
              <FilterInput
                inputId="tars-memory-profile-search"
                surface="dialog"
                label={localize('com_ui_tars_memory_profile_search')}
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
              />
            )}
            {searching && (
              <p className="text-text-secondary text-xs" aria-live="polite">
                {shown.length > 0
                  ? localize('com_ui_tars_memory_profile_matches', { count: shown.length })
                  : localize('com_ui_tars_memory_profile_no_match', { query: query.trim() })}
              </p>
            )}
            {items.length === 0 && (
              <p className="text-text-secondary text-sm">
                {localize('com_ui_tars_memory_profile_held_empty')}
              </p>
            )}
            <ul className="space-y-0.5">
              {shown.map((item) => {
                const meta = metaOf(item);
                const edited = isEdited(item);
                const current = item.lines.join('\n');
                return (
                  <li
                    key={item.id}
                    className={cn(
                      'group flex items-start gap-2 rounded-lg border px-3 py-1.5 text-sm',
                      meta?.danger ? 'border-border-destructive' : 'border-transparent',
                      !item.removed && !edited && typed.has(item.original)
                        ? 'bg-surface-active-alt'
                        : 'hover:bg-surface-hover',
                    )}
                  >
                    <div className="min-w-0 flex-1 py-1">
                      {item.removed ? (
                        <span className="text-text-secondary block break-words whitespace-pre-wrap line-through">
                          <Highlight text={item.original} query={highlight} />
                        </span>
                      ) : (
                        <InlineText
                          text={current}
                          editable={editable}
                          label={localize('com_ui_tars_memory_profile_edit_item', {
                            text: current,
                          })}
                          editLabel={localize('com_ui_tars_memory_content')}
                          onCommit={(text) => onEdit(item.id, text)}
                          onEditingChange={(editing) =>
                            setEditingId((id) => {
                              if (editing) {
                                return item.id;
                              }
                              return id === item.id ? null : id;
                            })
                          }
                          className="text-text-primary"
                        >
                          <Highlight text={current} query={highlight} />
                        </InlineText>
                      )}
                      {meta && (
                        <p
                          className={cn(
                            'mt-0.5 text-xs',
                            meta.danger ? 'text-text-destructive' : 'text-text-secondary',
                          )}
                        >
                          {meta.text}
                        </p>
                      )}
                    </div>
                    {editable && (
                      <div className="flex shrink-0 items-center gap-1">
                        {(item.removed || edited) && (
                          <Button
                            type="button"
                            variant="quiet"
                            size="xs"
                            aria-label={localize('com_ui_tars_memory_profile_restore_item', {
                              text: item.original,
                            })}
                            onMouseDown={keepInlineFocus}
                            onClick={() => onRestore(item.id)}
                          >
                            {localize('com_ui_tars_memory_profile_restore')}
                          </Button>
                        )}
                        {!item.removed && (
                          <Button
                            type="button"
                            variant="row-action-reveal"
                            size="icon-xs"
                            aria-label={localize('com_ui_tars_memory_profile_remove_item', {
                              text: current,
                            })}
                            onMouseDown={keepInlineFocus}
                            onClick={() => onRemove(item.id)}
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
