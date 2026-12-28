import { useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { Dropdown, EmptyState, useToastContext } from '@librechat/client';
import type { TTarsEdaAnswer, TTarsEdaAnswers, TTarsEdaDocument } from 'librechat-data-provider';
import { useTarsEdaRuleMutation, useTarsEdaRuleQuery } from '~/data-provider';
import { failureMessage, formatDateTime } from './shared';
import { ErrorCard, PanelContent } from '~/components/ui';
import ConfirmDelete from './ConfirmDelete';
import { useLocalize } from '~/hooks';
import ListSkeleton from './Skeleton';

/** `page12` → 12 */
const pageNumber = (page: string): number => Number(page.replace(/\D/g, ''));

const byPage = (answers: TTarsEdaAnswer[]): Array<[string, TTarsEdaAnswer[]]> => {
  const pages = new Map<string, TTarsEdaAnswer[]>();
  for (const answer of answers) {
    pages.set(answer.page, [...(pages.get(answer.page) ?? []), answer]);
  }
  return [...pages.entries()].sort(([a], [b]) => pageNumber(a) - pageNumber(b));
};

/** 元件答案: what users told the review tool a component is, which the conversion then follows. */
export default function Answers({ ownerId }: { ownerId: string }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [picked, setPicked] = useState<string | null>(null);
  const {
    data: documents = [],
    isLoading: isLoadingDocuments,
    isError,
    isFetching,
    refetch,
  } = useTarsEdaRuleQuery<TTarsEdaDocument[]>(ownerId, 'doc.list');
  const document = picked ?? documents[documents.length - 1]?.sha256 ?? '';
  const { data: answers, isLoading: isLoadingAnswers } = useTarsEdaRuleQuery<TTarsEdaAnswers>(
    ownerId,
    'answer.list',
    { document },
    { enabled: !!document },
  );
  const { mutateAsync, isLoading: busy } = useTarsEdaRuleMutation(ownerId);

  /** One call per answer: the engine deletes by id, and a page has only a handful. */
  const remove = async (targets: TTarsEdaAnswer[]) => {
    try {
      for (const answer of targets) {
        await mutateAsync({
          command: 'answer.delete',
          args: { document, page: pageNumber(answer.page), id: answer.id },
        });
      }
      showToast({ message: localize('com_ui_deleted'), status: 'success' });
    } catch (failure) {
      showToast({
        message: failureMessage(failure, localize('com_ui_tars_eda_error_delete')),
        status: 'error',
      });
    }
  };

  if (isError) {
    return (
      <div className="p-3">
        <ErrorCard
          message={
            <>
              <strong>{localize('com_ui_tars_eda_error_load_title')}</strong>
              <p>{localize('com_ui_tars_eda_error_load')}</p>
            </>
          }
          action={{
            label: localize('com_ui_retry'),
            disabled: isFetching,
            onClick: () => refetch(),
          }}
        />
      </div>
    );
  }

  const pages = byPage(answers?.answers ?? []);

  return (
    <>
      {documents.length > 0 && (
        <div className="shrink-0 px-3 pb-2">
          <Dropdown
            value={document}
            onChange={setPicked}
            options={documents.map((entry) => ({ value: entry.sha256, label: entry.name }))}
            className="w-full"
            triggerClassName="w-full"
            sameWidth
            ariaLabel={localize('com_ui_tars_eda_answers_document')}
          />
        </div>
      )}
      <PanelContent
        isLoading={isLoadingDocuments || (!!document && isLoadingAnswers)}
        skeleton={<ListSkeleton />}
        isEmpty={pages.length === 0}
        empty={
          <EmptyState
            icon={ClipboardCheck}
            title={localize('com_ui_tars_eda_answers_empty_title')}
            description={localize('com_ui_tars_eda_answers_empty')}
          />
        }
        className="px-3 pb-3"
      >
        <div className="space-y-3">
          {pages.map(([page, items]) => (
            <section key={page} aria-label={page}>
              <div className="flex items-center justify-between gap-2 pb-1">
                <h3 className="text-text-primary text-sm font-medium">
                  {localize('com_ui_tars_eda_answers_page', {
                    page: pageNumber(page),
                    count: items.length,
                  })}
                </h3>
                <ConfirmDelete
                  label={localize('com_ui_tars_eda_answers_delete_page')}
                  message={localize('com_ui_tars_eda_answers_delete_page_confirm', {
                    page: pageNumber(page),
                    count: items.length,
                  })}
                  disabled={busy}
                  onConfirm={() => remove(items)}
                />
              </div>
              <div className="space-y-1">
                {items.map((answer) => (
                  <div
                    key={answer.id}
                    className="border-border-light bg-surface-secondary flex items-start justify-between gap-2 rounded-lg border px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-text-primary text-sm break-words">
                        {answer.id} → {answer.cellname}
                      </p>
                      <p className="text-text-tertiary text-xs break-words">
                        {[answer.author_name, formatDateTime(answer.created), answer.note]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <ConfirmDelete
                      label={localize('com_ui_tars_eda_answers_delete')}
                      message={localize('com_ui_tars_eda_answers_delete_confirm', {
                        id: answer.id,
                        cellname: answer.cellname,
                      })}
                      disabled={busy}
                      onConfirm={() => remove([answer])}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </PanelContent>
    </>
  );
}
