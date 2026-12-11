import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import {
  Alert,
  Button,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsMemory } from 'librechat-data-provider';
import type { HeldItem, NewItem, ProfileSave } from './draft';
import {
  isTooLong,
  keptLines,
  addedLines,
  toHeldItems,
  countChanges,
  editHeldItem,
  newItemFlags,
  heldLongLines,
  orderNewItems,
  removeHeldItem,
  hasLongHeldEdit,
  planProfileSave,
  restoreHeldItem,
  getProfileDraftError,
} from './draft';
import {
  useGetUserQuery,
  useCreateTarsMemoryMutation,
  useDeleteTarsMemoryMutation,
  useUpdateTarsMemoryMutation,
} from '~/data-provider';
import { getTarsMemoryFailureKey, profileLines } from '../validate';
import { INLINE_EDITOR_ATTRIBUTE, isComposing } from './Inline';
import { useLocalize } from '~/hooks';
import Added from './Added';
import Held from './Held';

const { profileMaxItems } = TARS_MEMORY_LIMITS;

interface Snapshot {
  id: string | undefined;
  items: readonly string[];
  loading: boolean;
}

const sameItems = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index]);

interface ProfileDialogProps {
  /** The stored profile, if the user has one. */
  profile: TTarsMemory | undefined;
  /** Whether the initial memory list query is still loading. */
  isLoading?: boolean;
  /** Whether held lines may be edited and removed. */
  canUpdate: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pauses the panel's refresh while open, since a refresh can replace the profile's id. */
  trackDialog: () => () => void;
  children: React.ReactNode;
}

/**
 * Edits "Preferences and background" as a list: each line typed becomes its own item, and the
 * lines already held can be edited or removed. Nothing is sent until Save.
 */
export default function ProfileDialog({
  profile,
  isLoading = false,
  canUpdate,
  open,
  onOpenChange,
  trackDialog,
  children,
}: ProfileDialogProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data: user } = useGetUserQuery();
  const autoUpdate = user?.personalization?.memoryAutoUpdate !== false;
  const createMemory = useCreateTarsMemoryMutation();
  const updateMemory = useUpdateTarsMemoryMutation();
  const deleteMemory = useDeleteTarsMemoryMutation();
  const isSaving = createMemory.isLoading || updateMemory.isLoading || deleteMemory.isLoading;

  const liveItems = useMemo(() => profile?.items ?? [], [profile]);
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    id: profile?.id,
    items: liveItems,
    loading: isLoading,
  }));
  const [held, setHeld] = useState<HeldItem[]>(() => toHeldItems(liveItems));
  const [items, setItems] = useState<NewItem[]>([]);
  const [input, setInput] = useState('');
  const [heldOpen, setHeldOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [attempted, setAttempted] = useState(false);
  /** Incremented whenever index-based `held` ids are rebuilt, resetting internal `Held` state. */
  const [revision, setRevision] = useState(0);
  const nextId = useRef(0);
  const nextBatch = useRef(0);
  /** Guards `onSuccess` so a slow save started before closing cannot close a reopened dialog. */
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    return open ? trackDialog() : undefined;
  }, [open, trackDialog]);

  /** Each opening snapshots both profile id and items so background refreshes never split them. */
  const [wasOpen, setWasOpen] = useState(open);
  const [prevCanUpdate, setPrevCanUpdate] = useState(canUpdate);
  if (open !== wasOpen) {
    setWasOpen(open);
    setPrevCanUpdate(canUpdate);
    if (open) {
      setSnapshot({ id: profile?.id, items: liveItems, loading: isLoading });
      setHeld(toHeldItems(liveItems));
      setItems([]);
      setInput('');
      setHeldOpen(false);
      setQuery('');
      setAttempted(false);
      setRevision((count) => count + 1);
    }
  } else if (open && snapshot.loading && !isLoading) {
    /** Opened before the initial fetch finished: adopt the loaded profile without dropping typed input. */
    setPrevCanUpdate(canUpdate);
    setSnapshot({ id: profile?.id, items: liveItems, loading: false });
    setHeld(toHeldItems(liveItems));
    setRevision((count) => count + 1);
  } else if (canUpdate !== prevCanUpdate) {
    setPrevCanUpdate(canUpdate);
    if (open && !canUpdate) {
      /** Drop staged edits and removals when UPDATE is revoked so read-only rows cannot stay modified. */
      setHeld(toHeldItems(snapshot.items));
      setAttempted(false);
      setRevision((count) => count + 1);
    }
  }

  const stale =
    open &&
    !snapshot.loading &&
    !isLoading &&
    (profile?.id !== snapshot.id || !sameItems(liveItems, snapshot.items));

  const heldItems = snapshot.items;
  const displayItems = useMemo(() => orderNewItems(items), [items]);
  const kept = useMemo(() => keptLines(held), [held]);
  const keptSet = useMemo(() => new Set(kept), [kept]);
  const pending = profileLines(input);
  const added = addedLines(items, pending, kept);
  const changes = countChanges(held, added);
  const heldLong = useMemo(() => heldLongLines(heldItems), [heldItems]);
  const flags = useMemo(() => newItemFlags(items, kept), [items, kept]);
  const typed = useMemo(() => new Set(items.map((item) => item.text)), [items]);
  const over = changes.total > Math.max(profileMaxItems, heldItems.length);
  const error = getProfileDraftError({
    held,
    added,
    heldItems,
    typed: items.length + pending.length,
    canRemove: canUpdate,
  });

  const inputInvalid = (() => {
    if (!attempted || error == null) {
      return false;
    }
    if (error.key === 'com_ui_tars_memory_profile_error_none') {
      return true;
    }
    if (pending.length === 0) {
      return false;
    }
    if (error.key === 'com_ui_tars_memory_profile_error_exists') {
      return true;
    }
    const freshPending = pending.filter((line) => !keptSet.has(line) && !typed.has(line));
    if (error.key === 'com_ui_tars_memory_profile_error_length') {
      return freshPending.some((line) => isTooLong(line, heldLong));
    }
    return freshPending.length > 0;
  })();

  const handleOpenChange = (next: boolean) => {
    sessionRef.current += 1;
    onOpenChange(next);
  };

  const reloadSnapshot = () => {
    setSnapshot({ id: profile?.id, items: liveItems, loading: false });
    setHeld(toHeldItems(liveItems));
    setQuery('');
    setAttempted(false);
    setRevision((count) => count + 1);
  };

  const commitInput = (text = input) => {
    const lines = profileLines(text);
    setInput('');
    if (lines.length === 0) {
      return;
    }
    const batch = nextBatch.current++;
    const created = lines.map((line) => ({ id: nextId.current++, batch, text: line }));
    setItems((current) => [...current, ...created]);
  };

  const pullBack = () => {
    const newest = displayItems[0];
    if (!newest) {
      return;
    }
    setItems((current) => current.filter((item) => item.id !== newest.id));
    setInput(newest.text);
  };

  const editItem = (id: number, text: string) => {
    const [first, ...more] = profileLines(text);
    const extraIds = more.map(() => nextId.current++);
    setItems((current) =>
      current.flatMap((item) => {
        if (item.id !== id) {
          return [item];
        }
        return first == null
          ? []
          : [
              { ...item, text: first },
              ...more.map((line, index) => ({
                id: extraIds[index],
                batch: item.batch,
                text: line,
              })),
            ];
      }),
    );
  };

  const updateHeld = (id: number, change: (item: HeldItem) => HeldItem) =>
    setHeld((current) => current.map((item) => (item.id === id ? change(item) : item)));

  const heldChanged = changes.editing + changes.removing > 0;
  const summary = (() => {
    const values = { ...changes, max: profileMaxItems };
    if (heldChanged) {
      return localize('com_ui_tars_memory_profile_counts', values);
    }
    if (changes.adding > 0) {
      return localize('com_ui_tars_memory_profile_counts_add', values);
    }
    return localize('com_ui_tars_memory_profile_counts_none', values);
  })();

  const heldValues = {
    count: heldItems.length,
    max: profileMaxItems,
    editing: changes.editing,
    removing: changes.removing,
  };
  const heldSummary = localize(
    heldChanged
      ? 'com_ui_tars_memory_profile_held_changes'
      : 'com_ui_tars_memory_profile_held_count',
    heldValues,
  );

  const send = (
    plan: ProfileSave,
    handlers: { onSuccess: () => void; onError: (e: unknown) => void },
  ) => {
    if (plan.kind === 'create') {
      createMemory.mutate(plan.content, handlers);
    } else if (plan.kind === 'update') {
      updateMemory.mutate({ id: plan.id, content: plan.content }, handlers);
    } else {
      deleteMemory.mutate(plan.id, handlers);
    }
  };

  const handleSave = () => {
    if (isSaving || stale) {
      return;
    }
    setAttempted(true);
    if (error) {
      const needsHeld =
        error.key === 'com_ui_tars_memory_profile_error_items' ||
        (error.key === 'com_ui_tars_memory_error_profile_held' && canUpdate) ||
        (error.key === 'com_ui_tars_memory_profile_error_length' &&
          hasLongHeldEdit(held, heldLong));
      if (needsHeld) {
        setHeldOpen(true);
        setQuery('');
      }
      return;
    }
    const plan = planProfileSave(snapshot.id, held, added);
    if (!plan) {
      return;
    }
    const requestSession = sessionRef.current;
    send(plan, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_saved'), status: 'success' });
        if (sessionRef.current === requestSession) {
          handleOpenChange(false);
        }
      },
      onError: (failure) => {
        showToast({ message: localize(getTarsMemoryFailureKey(failure)), status: 'error' });
      },
    });
  };

  return (
    <OGDialog open={open} onOpenChange={handleOpenChange}>
      {children}
      <OGDialogTemplate
        title={localize(
          canUpdate ? 'com_ui_tars_memory_profile_title' : 'com_ui_tars_memory_profile_add_title',
        )}
        showCloseButton={false}
        className="w-11/12 md:max-w-2xl"
        mainClassName="max-h-[70vh] overflow-y-auto"
        onEscapeKeyDown={(event) => {
          if (
            isComposing(event) ||
            (event.target instanceof Element &&
              event.target.closest(`[${INLINE_EDITOR_ATTRIBUTE}]`))
          ) {
            event.preventDefault();
          }
        }}
        main={
          <div className="space-y-4">
            <Alert variant="neutral" icon={false} role="note">
              {localize(
                autoUpdate
                  ? 'com_ui_tars_memory_profile_notice_auto'
                  : 'com_ui_tars_memory_profile_notice',
              )}
            </Alert>
            {stale && (
              <Alert variant="warning">
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                  <span>
                    {localize(
                      heldChanged
                        ? 'com_ui_tars_memory_profile_stale_changes'
                        : 'com_ui_tars_memory_profile_stale',
                    )}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="shrink-0"
                    onClick={reloadSnapshot}
                  >
                    {localize('com_ui_tars_memory_profile_reload')}
                  </Button>
                </div>
              </Alert>
            )}
            <Added
              items={displayItems}
              flags={flags}
              heldLong={heldLong}
              input={input}
              canCommit={pending.length > 0}
              inputInvalid={inputInvalid}
              onInputChange={setInput}
              onCommit={commitInput}
              onPullBack={pullBack}
              onEdit={editItem}
              onRemove={(id) => setItems((current) => current.filter((item) => item.id !== id))}
              summary={summary}
              over={over}
              error={attempted && error ? localize(error.key, error.values) : null}
            />
            {(heldItems.length > 0 || snapshot.id != null) && (
              <Held
                key={revision}
                items={held}
                editable={canUpdate}
                open={heldOpen}
                onOpenChange={setHeldOpen}
                query={query}
                onQueryChange={setQuery}
                typed={typed}
                heldLong={heldLong}
                summary={heldSummary}
                onEdit={(id, text) => updateHeld(id, (item) => editHeldItem(item, text))}
                onRemove={(id) => updateHeld(id, removeHeldItem)}
                onRestore={(id) => updateHeld(id, restoreHeldItem)}
              />
            )}
          </div>
        }
        buttons={
          <Button
            type="button"
            variant="submit"
            onClick={handleSave}
            aria-label={localize('com_ui_save')}
            disabled={isSaving || stale}
          >
            {isSaving ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
