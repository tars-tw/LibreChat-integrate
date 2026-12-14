import { Bot } from 'lucide-react';
import { Chip } from '@librechat/client';
import type { TFileAgent } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Names the saved agent a file was uploaded for, or made in a chat with. */
export default function AgentChip({ agent, className }: { agent: TFileAgent; className?: string }) {
  const localize = useLocalize();
  const label = localize('com_files_agent_badge', { 0: agent.name });
  return (
    <Chip
      tone="info"
      size="xs"
      title={label}
      className={cn('min-w-0', className)}
      leading={<Bot className="size-3 shrink-0" aria-hidden="true" />}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{agent.name}</span>
    </Chip>
  );
}
