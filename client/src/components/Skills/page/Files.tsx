import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, TooltipAnchor } from '@librechat/client';
import { ChevronRight, FilePlus, FileText, Folder, ScrollText, Trash2, Upload } from 'lucide-react';
import type { TSkillFile } from 'librechat-data-provider';
import type { CSSProperties } from 'react';
import type { TreeEntry } from '~/components/Skills/utils/tree';
import { Rows, Section } from '~/components/Workspace/Page/Section';
import { parentFolders } from '~/components/Skills/utils/path';
import { buildFileTree } from '~/components/Skills/utils/tree';
import { useListSkillFilesQuery } from '~/data-provider';
import { Collapse, ErrorCard } from '~/components/ui';
import { useLocalize } from '~/hooks';
import UploadFiles from './Upload';
import Create from './Create';
import Remove from './Remove';
import { cn } from '~/utils';

const INSTRUCTIONS = 'SKILL.md';

/** One row of the file list: a 40px row with a 28px chip, the same anatomy as a tool row.
 *  The name opens it; what else can be done to it shows on hover and on focus. */
function Row({
  depth,
  icon: Icon,
  name,
  title,
  current,
  expanded,
  onOpen,
  onRemove,
  removeLabel,
}: {
  depth: number;
  icon: typeof FileText;
  name: string;
  title?: string;
  current?: boolean;
  expanded?: boolean;
  onOpen: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const localize = useLocalize();
  return (
    <div
      role="listitem"
      style={{ '--indent': `${depth}rem` } as CSSProperties}
      className={cn(
        'group hover:bg-surface-secondary relative ms-(--indent) flex items-center gap-2 rounded-lg py-1.5 pe-2',
        current && 'bg-surface-secondary',
      )}
    >
      <Button
        type="button"
        variant="row-content"
        className="min-w-0 flex-1"
        title={title}
        aria-current={current ? 'true' : undefined}
        aria-expanded={expanded}
        onClick={onOpen}
      >
        <span className="bg-surface-tertiary text-text-secondary flex size-7 shrink-0 items-center justify-center rounded-md">
          <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="text-text-primary min-w-0 flex-1 truncate text-sm font-medium">
          {name}
        </span>
        {expanded != null && (
          <ChevronRight
            className={cn(
              'text-text-tertiary size-3.5 shrink-0 rtl:rotate-180',
              expanded && 'rotate-90 rtl:-rotate-90',
            )}
            aria-hidden="true"
          />
        )}
      </Button>
      {onRemove != null && (
        <div className="no-touch:opacity-0 flex shrink-0 items-center group-focus-within:opacity-100 group-hover:opacity-100">
          <TooltipAnchor
            description={localize('com_ui_delete')}
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={removeLabel}
                onClick={onRemove}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}

/** The skill's files: SKILL.md first, which is the instructions, then what it bundles.
 *  Opening one shows it where the instructions are; the name in the list is the way back. */
export default function Files({
  skillId,
  active,
  editable,
  onOpen,
  onClose,
}: {
  skillId: string;
  /** The open file, or null while the instructions are showing. */
  active: string | null;
  /** Whether files can be added and removed. */
  editable: boolean;
  /** Opens a file, or the instructions for null. */
  onOpen: (path: string | null) => void;
  /** Closes the open file once it is deleted, along with any edits to it. */
  onClose: () => void;
}) {
  const localize = useLocalize();
  const [folders, setFolders] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<string | null>(null);
  const [adding, setAdding] = useState<'upload' | 'create' | null>(null);
  const filesQuery = useListSkillFilesQuery(skillId);
  const files: TSkillFile[] = useMemo(() => filesQuery.data?.files ?? [], [filesQuery.data]);
  const tree = useMemo(() => buildFileTree(files), [files]);

  /* The open file shows in the list wherever it is, so its folders open with it. */
  const reveal = useCallback((paths: string[]) => {
    const parents = paths.flatMap(parentFolders);
    if (parents.length > 0) {
      setFolders((prev) => new Set([...prev, ...parents]));
    }
  }, []);
  useEffect(() => {
    if (active != null) {
      reveal([active]);
    }
  }, [active, reveal]);

  /** Reads the list again, so that a name taken meanwhile is seen before it is written over. */
  const add = (how: 'upload' | 'create') => {
    void filesQuery.refetch();
    setAdding(how);
  };

  const toggle = (path: string) =>
    setFolders((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) {
        next.add(path);
      }
      return next;
    });

  const rows = (entries: TreeEntry[], depth: number) =>
    entries.map((entry) => {
      if (entry.type === 'folder') {
        const open = folders.has(entry.path);
        return (
          <div key={entry.path} role="presentation" className="flex flex-col">
            <Row
              depth={depth}
              icon={Folder}
              name={entry.name}
              title={entry.path}
              expanded={open}
              onOpen={() => toggle(entry.path)}
            />
            {/* Opens and closes with the shared height reveal; the closed contents are inert. */}
            <Collapse open={open}>{rows(entry.children ?? [], depth + 1)}</Collapse>
          </div>
        );
      }
      const instructions = entry.path === INSTRUCTIONS;
      return (
        <Row
          key={entry.path}
          depth={depth}
          icon={instructions ? ScrollText : FileText}
          name={entry.name}
          title={entry.path}
          current={instructions ? active == null : active === entry.path}
          onOpen={() => onOpen(instructions ? null : entry.path)}
          onRemove={editable && !instructions ? () => setRemoving(entry.path) : undefined}
          removeLabel={localize('com_ui_skill_file_delete', { 0: entry.name })}
        />
      );
    });

  return (
    <Section
      title={localize('com_ui_skill_files')}
      action={
        editable ? (
          <>
            <Button type="button" variant="section-add" onClick={() => add('upload')}>
              <Upload className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              {localize('com_ui_skill_upload_file')}
            </Button>
            <Button type="button" variant="section-add" onClick={() => add('create')}>
              <FilePlus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              {localize('com_ui_skill_new_file')}
            </Button>
          </>
        ) : undefined
      }
    >
      <Rows>
        <div role="list" aria-label={localize('com_ui_skill_files')} className="flex flex-col py-1">
          {rows(tree, 0)}
        </div>
      </Rows>
      {/* The list never loaded: the tree alone would read as a skill with no files. */}
      {filesQuery.isError && files.length === 0 && (
        <ErrorCard
          message={localize('com_ui_skill_files_load_error')}
          action={{
            label: localize('com_ui_retry'),
            onClick: () => void filesQuery.refetch(),
          }}
        />
      )}
      {adding === 'create' && (
        <Create
          skillId={skillId}
          files={files}
          onClose={() => setAdding(null)}
          onCreated={(path) => reveal([path])}
        />
      )}
      {adding === 'upload' && (
        <UploadFiles
          skillId={skillId}
          files={files}
          onClose={() => setAdding(null)}
          onUploaded={reveal}
          onFailed={() => void filesQuery.refetch()}
        />
      )}
      <Remove
        skillId={skillId}
        path={removing}
        onClose={() => setRemoving(null)}
        onRemoved={(path) => {
          if (active === path) {
            onClose();
          }
        }}
      />
    </Section>
  );
}
