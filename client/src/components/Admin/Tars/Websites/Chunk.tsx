import { Input, Label } from '@librechat/client';
import type { TTarsWebsiteSource } from 'librechat-data-provider';
import type { ChunkSettings } from './helpers';
import { WEBSITE_CHUNK, chunkProblem, storedChunk } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * Chunk size and overlap for a website about to be added. pwc_tars splits the
 * crawled page by characters with these, and keeps them for scheduled
 * re-crawls, which is why they cannot change once the site exists.
 */
export function ChunkFields({
  idPrefix,
  value,
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  value: ChunkSettings;
  onChange: (value: ChunkSettings) => void;
  disabled?: boolean;
}) {
  const localize = useLocalize();
  const problem = chunkProblem(value);
  const sizeId = `${idPrefix}-chunk-size`;
  const overlapId = `${idPrefix}-chunk-overlap`;
  const errorId = `${idPrefix}-chunk-error`;

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={sizeId}>{localize('com_ui_tars_web_chunk_size_chars')}</Label>
          <Input
            id={sizeId}
            type="number"
            inputMode="numeric"
            min={WEBSITE_CHUNK.min}
            max={WEBSITE_CHUNK.max}
            step={1}
            value={value.chunkSize}
            onChange={(event) => onChange({ ...value, chunkSize: event.target.value })}
            aria-invalid={problem === 'size'}
            aria-describedby={problem === 'size' ? errorId : undefined}
            disabled={disabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={overlapId}>{localize('com_ui_tars_web_chunk_overlap_chars')}</Label>
          <Input
            id={overlapId}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={value.chunkOverlap}
            onChange={(event) => onChange({ ...value, chunkOverlap: event.target.value })}
            aria-invalid={problem === 'overlap'}
            aria-describedby={problem === 'overlap' ? errorId : undefined}
            disabled={disabled}
          />
        </div>
      </div>
      {problem == null ? (
        <p className="text-text-secondary text-xs">
          {localize('com_ui_tars_web_chunk_hint', {
            0: String(WEBSITE_CHUNK.min),
            1: String(WEBSITE_CHUNK.max),
          })}
        </p>
      ) : (
        <p id={errorId} className="text-status-error text-xs">
          {problem === 'size'
            ? localize('com_ui_tars_web_chunk_size_invalid', {
                0: String(WEBSITE_CHUNK.min),
                1: String(WEBSITE_CHUNK.max),
              })
            : localize('com_ui_tars_web_chunk_overlap_invalid')}
        </p>
      )}
    </div>
  );
}

/** The chunk settings a stored site was split with, for its edit form. */
export function StoredChunk({
  website,
}: {
  website: Pick<TTarsWebsiteSource, 'chunk_size' | 'chunk_overlap'>;
}) {
  const localize = useLocalize();
  const stored = storedChunk(website);

  return (
    <div className="space-y-1.5">
      <p className="text-text-primary text-sm font-medium">
        {localize('com_ui_tars_web_chunk_settings')}
      </p>
      <p className="border-border-light text-text-secondary rounded-md border px-3 py-2 text-sm">
        {stored == null
          ? localize('com_ui_tars_web_chunk_unset', {
              0: String(WEBSITE_CHUNK.size),
              1: String(WEBSITE_CHUNK.overlap),
            })
          : localize('com_ui_tars_web_chunk_summary', {
              0: String(stored.chunkSize),
              1: String(stored.chunkOverlap),
            })}
      </p>
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_web_chunk_locked')}</p>
    </div>
  );
}
