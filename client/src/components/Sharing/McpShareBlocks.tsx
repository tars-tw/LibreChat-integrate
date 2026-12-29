import { Alert, Button } from '@librechat/client';
import type { TTarsMcpShareBlock } from 'librechat-data-provider';
import { shareGapLabel } from './gaps';
import { useLocalize } from '~/hooks';

/** Who a share was refused for, and which knowledge bases, Workflow projects, MCP servers or
 *  tools each of them lacks, with one button to leave them all out. */
export default function McpShareBlocks({
  blocks,
  onRemove,
}: {
  blocks: TTarsMcpShareBlock[];
  onRemove: () => void;
}) {
  const localize = useLocalize();

  return (
    <Alert variant="error">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">{localize('com_ui_tars_mcp_share_blocked')}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRemove}>
            {localize('com_ui_tars_mcp_share_remove_blocked', { 0: blocks.length })}
          </Button>
        </div>
        <ul className="list-disc space-y-0.5 ps-4">
          {blocks.map((block) => (
            <li key={`${block.principal_type}-${block.idOnTheSource}`} className="break-words">
              <span className="font-medium">{block.name}</span>
              {': '}
              {shareGapLabel(block, localize)}
            </li>
          ))}
        </ul>
      </div>
    </Alert>
  );
}
