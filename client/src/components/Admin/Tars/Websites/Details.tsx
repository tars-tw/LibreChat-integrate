import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { TTarsWebsiteAuthor, TTarsWebsiteSource } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { SCHEDULE_JOB_AUTHOR, boundNames, formatWebsiteTime, storedChunk } from './helpers';
import { formatCount } from '../Knowledge/Detail/helpers';
import { useGrantedNames } from '../Sources/HiddenGrants';
import { useLocalize } from '~/hooks';

/**
 * Everything pwc_tars stores about one website dataset.
 *
 * The crawl results (words, tokens, chunk settings) are written back by the
 * import, so this is where an operator confirms what a run actually produced.
 */
export default function WebsiteDetails({
  website,
  onClose,
}: {
  website: TTarsWebsiteSource;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const names = useGrantedNames(boundNames(website), website);
  const chunk = storedChunk(website);

  const authorName = (id: string | null, author: TTarsWebsiteAuthor | null | undefined) => {
    if (author != null) {
      const name = author.display_name?.trim() ?? '';
      return name === '' || name === author.username
        ? author.username
        : localize('com_ui_tars_web_author', { 0: name, 1: author.username });
    }
    if (id === SCHEDULE_JOB_AUTHOR) {
      return localize('com_ui_tars_web_author_schedule');
    }
    return id ?? '';
  };

  const row = (labelKey: TranslationKeys, value: string) => (
    <div className="grid grid-cols-3 gap-3 py-1.5">
      <dt className="text-text-secondary">{localize(labelKey)}</dt>
      <dd className="text-text-primary col-span-2 break-words">{value === '' ? '—' : value}</dd>
    </div>
  );

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={website.name ?? localize('com_ui_tars_web_details')}
        showCloseButton={true}
        showCancelButton={false}
        className="w-11/12 max-w-lg"
        main={
          <div className="space-y-3">
            <a
              href={website.url ?? '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="text-text-primary flex items-center gap-1.5 text-sm break-all hover:underline"
            >
              {website.url ?? '—'}
              <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            </a>

            <dl className="divide-border-light divide-y text-sm">
              {row('com_ui_description', website.description ?? '')}
              {row(
                'com_ui_tars_web_knowledge_base',
                names.length > 0 ? names.join(', ') : localize('com_ui_tars_web_unbound'),
              )}
              {row(
                'com_ui_tars_users_status',
                localize(
                  website.status === 0
                    ? 'com_ui_tars_db_status_disabled'
                    : 'com_ui_tars_db_status_enabled',
                ),
              )}
              {row('com_ui_tars_web_word_count', formatCount(website.word_count))}
              {row('com_ui_tars_web_tokens', formatCount(website.tokens))}
              {row(
                'com_ui_tars_web_chunk_settings',
                chunk == null
                  ? ''
                  : localize('com_ui_tars_web_chunk_summary', {
                      0: String(chunk.chunkSize),
                      1: String(chunk.chunkOverlap),
                    }),
              )}
              {row(
                'com_ui_tars_web_created_by',
                authorName(website.created_by, website.created_by_user),
              )}
              {row(
                'com_ui_tars_db_created_at',
                formatWebsiteTime(website.created_at, i18n.language),
              )}
              {row(
                'com_ui_tars_web_updated_by',
                authorName(website.updated_by, website.updated_by_user),
              )}
              {row(
                'com_ui_tars_db_updated_at',
                formatWebsiteTime(website.updated_at, i18n.language),
              )}
            </dl>
          </div>
        }
        buttons={
          <Button variant="outline" onClick={onClose}>
            {localize('com_ui_close')}
          </Button>
        }
      />
    </OGDialog>
  );
}
