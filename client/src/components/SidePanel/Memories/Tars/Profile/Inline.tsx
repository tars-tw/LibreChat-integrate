import { useEffect, useRef, useState } from 'react';
import { TextareaAutosize } from '@librechat/client';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { cn } from '~/utils';

/** Marks an open inline editor, so Escape cancels its edit instead of closing the dialog. */
export const INLINE_EDITOR_ATTRIBUTE = 'data-profile-inline';

/** Whether a keystroke is part of an IME composition, which must never commit or dismiss. */
export const isComposing = (event: {
  isComposing?: boolean;
  nativeEvent?: { isComposing: boolean };
  keyCode: number;
}): boolean =>
  (event.nativeEvent?.isComposing ?? event.isComposing ?? false) || event.keyCode === 229;

/** Prevents a mouse press on row actions from blurring an inline editor and shifting layout before click. */
export const keepInlineFocus = (event: MouseEvent): void => {
  event.preventDefault();
};

interface InlineTextProps {
  text: string;
  /** The accessible name of the line while it reads as a button, such as "Edit: …". */
  label: string;
  /** The editor's accessible name. */
  editLabel: string;
  editable: boolean;
  onCommit: (text: string) => void;
  onEditingChange?: (editing: boolean) => void;
  className?: string;
  /** What the line shows, such as the text with a search match marked; defaults to the text. */
  children?: ReactNode;
}

/**
 * A line that turns into its own editor when clicked: Enter or leaving the field keeps the
 * edit, Escape drops it.
 */
export default function InlineText({
  text,
  label,
  editLabel,
  editable,
  onCommit,
  onEditingChange,
  className,
  children,
}: InlineTextProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [prevText, setPrevText] = useState(text);
  const settled = useRef(false);
  /** Enter and Escape hand focus back to the line; a click elsewhere keeps it where it went. */
  const refocus = useRef(false);
  const onEditingChangeRef = useRef(onEditingChange);
  onEditingChangeRef.current = onEditingChange;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const lineRef = useRef<HTMLButtonElement>(null);

  if (text !== prevText) {
    setPrevText(text);
    if (draft != null) {
      setDraft(null);
    }
  }
  if (!editable && draft != null) {
    setDraft(null);
  }
  const editing = editable && draft != null;

  /** Sync editing status (including on unmount) and move the caret to the end only when opening. */
  useEffect(() => {
    if (!editing) {
      if (refocus.current) {
        refocus.current = false;
        lineRef.current?.focus();
      }
      return;
    }
    onEditingChangeRef.current?.(true);
    const field = fieldRef.current;
    if (field) {
      field.focus();
      const end = field.value.length;
      field.setSelectionRange(end, end);
    }
    return () => {
      onEditingChangeRef.current?.(false);
    };
  }, [editing]);

  const start = () => {
    settled.current = false;
    setDraft(text);
  };

  const finish = (keep: boolean) => {
    if (settled.current || draft == null) {
      return;
    }
    settled.current = true;
    setDraft(null);
    if (keep && draft !== text) {
      onCommit(draft);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    /** Enter saves; Shift+Enter stays a newline so a user can split one line into several on commit. */
    if (event.key === 'Enter' && !event.shiftKey && !isComposing(event)) {
      event.preventDefault();
      refocus.current = true;
      finish(true);
      return;
    }
    if (event.key === 'Escape' && !isComposing(event)) {
      event.preventDefault();
      event.stopPropagation();
      refocus.current = true;
      finish(false);
    }
  };

  if (editing) {
    return (
      <TextareaAutosize
        {...{ [INLINE_EDITOR_ATTRIBUTE]: '' }}
        ref={fieldRef}
        variant="field"
        value={draft}
        aria-label={editLabel}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => finish(true)}
        className="resize-none"
      />
    );
  }

  const content = children ?? text;
  if (!editable) {
    return (
      <span className={cn('block break-words whitespace-pre-wrap', className)}>{content}</span>
    );
  }
  return (
    <button
      ref={lineRef}
      type="button"
      aria-label={label}
      onClick={start}
      className={cn(
        'focus-visible:ring-focus-control block w-full cursor-text rounded-sm text-start break-words whitespace-pre-wrap focus-visible:ring-2 focus-visible:outline-hidden',
        className,
      )}
    >
      {content}
    </button>
  );
}
