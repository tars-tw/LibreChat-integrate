import { stripLangChainTroubleshootingUrl } from 'librechat-data-provider';
import {
  AgentRunBalanceError,
  AgentModelPolicyError,
  MCP_NOT_READY_MESSAGE,
  GENERIC_PROVIDER_ERROR,
} from '../errors';
import { PreflightError } from '../authority/readiness';
import { TarsTokenQuotaError } from '~/tars/quota';

/**
 * Provider failure text for the gateway's callers. They read the provider's own words: pwc_tars
 * tells a rate limit from any other failure by this message.
 */
export function getUserFacingProviderError(error: unknown, protectionEnabled: boolean): string {
  if (error instanceof AgentModelPolicyError || error instanceof AgentRunBalanceError) {
    return error.message;
  }
  if (error instanceof TarsTokenQuotaError) {
    return error.reason;
  }
  if (error instanceof PreflightError) {
    return MCP_NOT_READY_MESSAGE;
  }
  if (protectionEnabled) {
    return GENERIC_PROVIDER_ERROR;
  }
  if (!(error instanceof Error)) {
    return 'An error occurred';
  }
  return stripLangChainTroubleshootingUrl(error.message) || GENERIC_PROVIDER_ERROR;
}
