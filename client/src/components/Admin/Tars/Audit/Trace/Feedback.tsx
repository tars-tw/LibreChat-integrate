import type { TTarsAuditMessage } from 'librechat-data-provider';
import { FeedbackBadges } from '../Badges';
import { commentLines } from '../helpers';
import { useLocalize } from '~/hooks';

/** The rating fields of the report's row; the trace itself holds none. */
export type TraceFeedbackData = Pick<
  TTarsAuditMessage,
  'like_counts' | 'dislike_counts' | 'comments'
>;

/** What the user thought of the reply; nothing when they left no feedback. */
export default function TraceFeedback({ feedback }: { feedback: TraceFeedbackData }) {
  const localize = useLocalize();
  const likes = Number(feedback.like_counts || 0);
  const dislikes = Number(feedback.dislike_counts || 0);
  const comments = commentLines(feedback.comments);
  if (likes === 0 && dislikes === 0 && comments.length === 0) {
    return null;
  }
  return (
    <div className="border-border-light space-y-1.5 border-t pt-2">
      <div className="text-text-secondary flex flex-wrap items-center gap-2 text-xs font-medium">
        {localize('com_ui_tars_audit_tab_feedback')}
        <FeedbackBadges likes={likes} dislikes={dislikes} comments={0} hideEmpty />
      </div>
      {comments.length > 0 && (
        <ul className="text-text-primary space-y-0.5 text-sm">
          {comments.map((line, index) => (
            <li key={index} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
