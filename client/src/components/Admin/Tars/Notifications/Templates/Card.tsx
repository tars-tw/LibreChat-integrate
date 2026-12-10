import { ExternalLink } from 'lucide-react';
import type { TTarsJsonField } from 'librechat-data-provider';
import { cn } from '~/utils';

/** The part of Adaptive Card 1.4 pwc_tars's renderer writes; anything else is skipped. */
type CardElement = {
  type?: string;
  text?: string;
  size?: string;
  weight?: string;
  color?: string;
  isSubtle?: boolean;
  wrap?: boolean;
  spacing?: string;
  style?: string;
  width?: string;
  verticalContentAlignment?: string;
  items?: CardElement[];
  columns?: CardElement[];
  facts?: { title?: string; value?: string }[];
};

type CardAction = { type?: string; title?: string; url?: string };

type AdaptiveCard = { body?: CardElement[]; actions?: CardAction[] };

const CONTAINER_STYLES: Record<string, string> = {
  attention: 'bg-status-error-subtle',
  warning: 'bg-status-warning-subtle',
  good: 'bg-status-success-subtle',
  accent: 'bg-status-info-subtle',
  emphasis: 'bg-surface-secondary',
};

const TEXT_COLORS: Record<string, string> = {
  attention: 'text-status-error',
  warning: 'text-status-warning',
  good: 'text-status-success',
  accent: 'text-status-info',
};

const TEXT_SIZES: Record<string, string> = {
  small: 'text-xs',
  medium: 'text-base',
  large: 'text-lg',
  extralarge: 'text-xl',
};

const SPACING: Record<string, string> = {
  none: 'mt-0',
  small: 'mt-1',
  medium: 'mt-3',
  large: 'mt-5',
  extralarge: 'mt-6',
};

const lower = (value?: string) => (value ?? '').toLowerCase();

const isRecord = (value: TTarsJsonField): value is { [key: string]: TTarsJsonField } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWebLink = (url?: string): url is string => url != null && /^https?:\/\//i.test(url);

/** Spacing above every element but the first of its container. */
const spaced = (element: CardElement, index: number) =>
  index === 0 ? '' : (SPACING[lower(element.spacing)] ?? 'mt-2');

function TextBlock({ element }: { element: CardElement }) {
  return (
    <p
      className={cn(
        TEXT_SIZES[lower(element.size)] ?? 'text-sm',
        lower(element.weight) === 'bolder' && 'font-semibold',
        TEXT_COLORS[lower(element.color)] ??
          (element.isSubtle === true ? 'text-text-secondary' : 'text-text-primary'),
        element.wrap === true ? 'break-words whitespace-pre-line' : 'truncate',
      )}
    >
      {element.text}
    </p>
  );
}

function Elements({ elements }: { elements: CardElement[] }) {
  return (
    <>
      {elements.map((element, index) => (
        <div key={index} className={spaced(element, index)}>
          <Element element={element} />
        </div>
      ))}
    </>
  );
}

function Element({ element }: { element: CardElement }) {
  switch (element.type) {
    case 'TextBlock':
      return <TextBlock element={element} />;
    case 'Container':
      return (
        <div
          className={cn(
            'rounded-md',
            CONTAINER_STYLES[lower(element.style)] != null &&
              cn(CONTAINER_STYLES[lower(element.style)], 'px-3 py-2.5'),
          )}
        >
          <Elements elements={element.items ?? []} />
        </div>
      );
    case 'ColumnSet':
      return (
        <div className="flex gap-3">
          {(element.columns ?? []).map((column, index) => (
            <div
              key={index}
              className={cn(
                'min-w-0',
                lower(column.width) === 'auto' ? 'shrink-0' : 'flex-1',
                lower(column.verticalContentAlignment) === 'center' && 'self-center',
              )}
            >
              <Elements elements={column.items ?? []} />
            </div>
          ))}
        </div>
      );
    case 'FactSet':
      return (
        <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {(element.facts ?? []).map((fact, index) => (
            <div key={index} className="contents">
              <dt className="text-text-primary font-semibold">{fact.title}</dt>
              <dd className="text-text-primary break-words">{fact.value}</dd>
            </div>
          ))}
        </dl>
      );
    default:
      return null;
  }
}

/**
 * A close likeness of the Teams card, drawn with the page's own styles: the layout,
 * colours and buttons pwc_tars sends, not Teams' exact rendering.
 */
export default function TeamsCard({ card }: { card: TTarsJsonField }) {
  const { body = [], actions = [] } = isRecord(card)
    ? (card as AdaptiveCard)
    : ({} as AdaptiveCard);
  const links = actions.filter(
    (action) => action.type === 'Action.OpenUrl' && isWebLink(action.url),
  );

  return (
    <div className="border-border-light bg-surface-primary max-w-2xl overflow-hidden rounded-lg border shadow-sm">
      <div className="p-4">
        <Elements elements={body} />
      </div>
      {links.length > 0 && (
        <div className="border-border-light flex flex-wrap gap-2 border-t px-4 py-3">
          {links.map((action) => (
            <a
              key={action.url}
              href={action.url}
              target="_blank"
              rel="noopener noreferrer"
              className="border-border-medium text-text-primary hover:bg-surface-hover focus-visible:ring-focus-control inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
            >
              {action.title}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
