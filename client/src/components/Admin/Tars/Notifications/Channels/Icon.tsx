import { Mail, MessagesSquare } from 'lucide-react';
import { cn } from '~/utils';

export type ChannelKind = 'email' | 'teams';

const LOOKS: Record<ChannelKind, { Glyph: typeof Mail; tint: string; tone: string }> = {
  email: { Glyph: Mail, tint: 'bg-status-info-subtle', tone: 'text-status-info' },
  teams: { Glyph: MessagesSquare, tint: 'bg-series-2/15', tone: 'text-series-2' },
};

/** The tile that marks a channel's kind wherever one is listed or offered. */
export default function ChannelIcon({ kind }: { kind: ChannelKind }) {
  const { Glyph, tint, tone } = LOOKS[kind];
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', tint)}>
      <Glyph className={cn('size-4.5', tone)} aria-hidden />
    </span>
  );
}
