import { useRef, useState, useLayoutEffect } from 'react';
import { Bell, Layers, Server, ShieldAlert, CalendarClock } from 'lucide-react';
import type { TTarsNotificationEvent } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type EventLook = {
  icon: LucideIcon;
  tint: string;
  color: string;
  labelKey: TranslationKeys;
};

/** Each event category's mark and name (pwc_tars `notification_event.category`). */
const CATEGORY_LOOKS = new Map<string, EventLook>([
  [
    'knowledge_base',
    {
      icon: CalendarClock,
      tint: 'bg-series-3/15',
      color: 'text-series-3',
      labelKey: 'com_ui_tars_notif_category_knowledge_base',
    },
  ],
  [
    'auth',
    {
      icon: ShieldAlert,
      tint: 'bg-series-5/15',
      color: 'text-series-5',
      labelKey: 'com_ui_tars_notif_category_auth',
    },
  ],
  [
    'system',
    {
      icon: Server,
      tint: 'bg-series-1/15',
      color: 'text-series-1',
      labelKey: 'com_ui_tars_notif_category_system',
    },
  ],
]);

const OTHER_LOOK: EventLook = {
  icon: Bell,
  tint: 'bg-series-8/15',
  color: 'text-series-8',
  labelKey: 'com_ui_tars_notif_category_other',
};

export const lookOf = (event: TTarsNotificationEvent): EventLook =>
  CATEGORY_LOOKS.get(event.category) ?? OTHER_LOOK;

/** Events by category, in the order pwc_tars sorts them. */
function groupByCategory(events: TTarsNotificationEvent[]) {
  const groups = new Map<string, TTarsNotificationEvent[]>();
  for (const event of events) {
    const group = groups.get(event.category);
    if (group == null) {
      groups.set(event.category, [event]);
    } else {
      group.push(event);
    }
  }
  return [...groups.entries()];
}

/**
 * Every event, grouped by category, with whether it sends at all and what the tab adds
 * (`badge`: a rule count, a customized mark). A phone gets the same buttons as one scrolling row.
 */
const itemClass = (current: boolean) =>
  cn(
    'focus-visible:ring-ring-primary flex shrink-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none md:w-full md:shrink',
    current
      ? 'border-border-medium bg-surface-active-alt text-text-primary'
      : 'text-text-secondary hover:bg-surface-hover border-transparent',
  );

export default function EventNav({
  events,
  selected,
  onSelect,
  badge,
  all,
}: {
  events: TTarsNotificationEvent[];
  selected: string;
  onSelect: (code: string) => void;
  badge?: (event: TTarsNotificationEvent) => ReactNode;
  /** A first item covering every event, selected as `''` (發送紀錄's 全部事件). */
  all?: { label: string; badge?: ReactNode };
}) {
  const localize = useLocalize();
  return (
    <nav
      aria-label={localize('com_ui_tars_notif_events')}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:sticky md:top-4 md:mx-0 md:flex-col md:gap-4 md:self-start md:overflow-visible md:px-0 md:pb-0"
    >
      {all != null && (
        <div className="contents md:block">
          <button
            type="button"
            aria-current={selected === '' ? 'true' : undefined}
            onClick={() => onSelect('')}
            className={itemClass(selected === '')}
          >
            <span className="bg-surface-tertiary flex size-7 shrink-0 items-center justify-center rounded-md">
              <Layers className="text-text-secondary size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{all.label}</span>
            {all.badge}
          </button>
        </div>
      )}
      {groupByCategory(events).map(([category, items]) => {
        const look = CATEGORY_LOOKS.get(category) ?? OTHER_LOOK;
        return (
          <div key={category} className="contents md:block md:space-y-1">
            <h2 className="text-text-tertiary hidden px-2 text-xs font-medium md:block">
              {localize(look.labelKey)}
            </h2>
            {items.map((event) => {
              const Icon = look.icon;
              const current = event.code === selected;
              return (
                <button
                  key={event.code}
                  type="button"
                  aria-current={current ? 'true' : undefined}
                  onClick={() => onSelect(event.code)}
                  className={itemClass(current)}
                >
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-md',
                      look.tint,
                    )}
                  >
                    <Icon className={cn('size-4', look.color)} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{event.name}</span>
                    {!event.is_enabled && (
                      <span className="text-text-tertiary block text-xs">
                        {localize('com_ui_disabled')}
                      </span>
                    )}
                  </span>
                  {badge?.(event)}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/** The event's description, two lines until the reader asks for the rest. */
export function EventDescription({ text }: { text: string }) {
  const localize = useLocalize();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element == null || open) {
      return;
    }
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <div className="space-y-0.5">
      <p ref={ref} className={cn('text-text-secondary text-sm', !open && 'line-clamp-2')}>
        {text}
      </p>
      {(clipped || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="text-text-tertiary hover:text-text-primary focus-visible:ring-ring-primary rounded text-xs underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          {localize(open ? 'com_ui_show_less' : 'com_ui_show_more')}
        </button>
      )}
    </div>
  );
}
