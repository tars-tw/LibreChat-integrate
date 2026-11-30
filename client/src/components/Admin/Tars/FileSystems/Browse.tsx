import { ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';

/** One step of the way from a browser's root to the folder on screen. */
export type LocationStep = { key: string; name: string; onOpen: () => void };

/**
 * Where a file-server browser is: earlier steps open their folder, the last
 * one is the folder on screen. Shared by the document-group editor and the
 * knowledge-base folder picker so both read the same.
 */
export function LocationBar({
  label,
  steps,
  disabled = false,
}: {
  label: string;
  steps: LocationStep[];
  disabled?: boolean;
}) {
  return (
    <nav
      aria-label={label}
      className="bg-surface-secondary flex min-w-0 flex-wrap items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm"
    >
      <FolderOpen className="text-accent-primary size-4 shrink-0" aria-hidden />
      {steps.map((step, index) => (
        <span key={step.key} className="flex min-w-0 items-center gap-1">
          {index > 0 && <ChevronRight className="text-text-tertiary size-3.5" aria-hidden />}
          {index === steps.length - 1 ? (
            <span className="text-accent-primary font-semibold break-all" aria-current="page">
              {step.name}
            </span>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={step.onOpen}
              className="text-text-secondary hover:text-text-primary break-all hover:underline"
            >
              {step.name}
            </button>
          )}
        </span>
      ))}
    </nav>
  );
}

/** A folder's subfolders as buttons that open them. */
export function FolderChips({
  label,
  folders,
  onOpen,
}: {
  label: string;
  folders: { key: string; name: string; title?: string }[];
  onOpen: (key: string) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {folders.map((folder) => (
        <li key={folder.key}>
          <button
            type="button"
            onClick={() => onOpen(folder.key)}
            className="border-accent-primary/30 bg-accent-primary/10 hover:bg-accent-primary/20 text-text-primary flex max-w-[18rem] items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
            title={folder.title ?? folder.name}
          >
            <Folder className="text-accent-primary size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{folder.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The files in the folder on screen, each marked as a file so they read apart from folders. */
export function FileNames({ label, names }: { label: string; names: string[] }) {
  return (
    <ul
      aria-label={label}
      className="border-border-light bg-surface-primary max-h-56 divide-y overflow-y-auto rounded-md border text-xs"
    >
      {names.map((name) => (
        <li key={name} className="text-text-primary flex items-center gap-2 px-3 py-1">
          <FileText className="text-text-tertiary size-3.5 shrink-0" aria-hidden />
          <span className="truncate" title={name}>
            {name}
          </span>
        </li>
      ))}
    </ul>
  );
}
