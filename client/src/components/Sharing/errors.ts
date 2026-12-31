import {
  TARS_MCP_SHARE_BLOCKED,
  TARS_MCP_PUBLIC_SHARE_BLOCKED,
  TARS_MCP_SHARE_CHECK_UNAVAILABLE,
} from 'librechat-data-provider';
import type { TTarsMcpShareBlock } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { shareGapLabel } from './gaps';

const PERMISSION_ERROR_KEYS: Record<string, TranslationKeys> = {
  RESOURCE_PERMISSIONS_BUSY: 'com_ui_permissions_busy',
  RESOURCE_PERMISSIONS_UNAVAILABLE: 'com_ui_permissions_unavailable',
  PERMISSION_AUDIT_UNAVAILABLE: 'com_ui_permissions_audit_unavailable',
  PRINCIPAL_PREPARATION_FAILED: 'com_ui_permissions_principal_preparation_failed',
  DIRECTORY_VERIFICATION_UNAVAILABLE: 'com_ui_permissions_directory_verification_unavailable',
  SLACK_BOT_MANAGERS_LIMIT: 'com_ui_slack_bot_managers_max_people',
  SLACK_BOT_SHARING_CHANGED: 'com_ui_slack_bot_sharing_changed',
  SLACK_BOT_SHARING_BOTH: 'com_ui_slack_bot_sharing_both',
  SLACK_BOT_SHARING_INCOMPLETE: 'com_ui_slack_bot_sharing_incomplete',
  [TARS_MCP_SHARE_BLOCKED]: 'com_ui_tars_mcp_share_blocked',
  [TARS_MCP_PUBLIC_SHARE_BLOCKED]: 'com_ui_tars_mcp_share_public_blocked',
  [TARS_MCP_SHARE_CHECK_UNAVAILABLE]: 'com_ui_tars_mcp_share_check_unavailable',
};

type ErrorData = { code?: string; blocked?: TTarsMcpShareBlock[] };

const errorData = (error: unknown): ErrorData | undefined =>
  (error as { response?: { data?: ErrorData } } | null)?.response?.data;

/** The localized message for a failed permission update, from the stable code the API returns. */
export function permissionErrorKey(error: unknown): TranslationKeys {
  const code = errorData(error)?.code;
  return (code && PERMISSION_ERROR_KEYS[code]) || 'com_ui_permissions_failed_update';
}

/** Who a share was refused for, when it was refused over their MCP assignments. */
export function mcpShareBlocks(error: unknown): TTarsMcpShareBlock[] {
  return errorData(error)?.blocked ?? [];
}

/**
 * Why saving an agent was refused for the people it is already shared with, or `null` when
 * the failure was something else. Those people are not on screen as they are in the share
 * dialog, so the toast has to name them and what each lacks.
 */
export function agentSaveShareError(
  error: unknown,
  localize: (key: TranslationKeys, values?: Record<string, string | number>) => string,
): string | null {
  const data = errorData(error);
  switch (data?.code) {
    case TARS_MCP_SHARE_BLOCKED:
      return localize('com_ui_tars_mcp_save_blocked', {
        details: (data.blocked ?? [])
          .map((block) => `${block.name}: ${shareGapLabel(block, localize)}`)
          .join('; '),
      });
    case TARS_MCP_PUBLIC_SHARE_BLOCKED:
      return localize('com_ui_tars_mcp_save_public_blocked');
    case TARS_MCP_SHARE_CHECK_UNAVAILABLE:
      return localize('com_ui_tars_mcp_share_check_unavailable');
    default:
      return null;
  }
}
