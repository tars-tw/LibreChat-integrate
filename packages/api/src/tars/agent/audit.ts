import { logger } from '@librechat/data-schemas';
import { tarsFetch } from '../client';

export type TarsAgentAuditAction = 'CREATE' | 'UPDATE' | 'DELETE';

interface TarsAgentAuditParams {
  actionType: TarsAgentAuditAction;
  tarsUserId?: string;
  agentId: string;
  agentName: string;
  description: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
}

/**
 * 將 LibreChat Agent 操作記錄寫入 TARS sys_action_log。
 * 稽核 API 失敗不得影響原本的 Agent 操作。
 */
export async function recordTarsAgentAudit({
  actionType,
  tarsUserId,
  agentId,
  agentName,
  description,
  beforeData,
  afterData,
}: TarsAgentAuditParams): Promise<void> {
  if (!tarsUserId) {
    logger.warn('[Agent Audit] Missing TARS user ID; audit log skipped');
    return;
  }

  try {
    await tarsFetch('/api/system_action_log/record_external_action', {
      method: 'POST',
      asUser: tarsUserId,
      body: {
        action_type: actionType,
        target_id: agentId,
        target_name: agentName,
        description,
        before_data: beforeData ?? null,
        after_data: afterData ?? null,
      },
    });
  } catch (error) {
    logger.error('[Agent Audit] Failed to record Agent audit log', error);
  }
}
