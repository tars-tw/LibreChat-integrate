import type { TTarsNotificationOverview } from 'librechat-data-provider';

export type EmailState = 'not_configured' | 'disabled' | 'failed' | 'verified' | 'untested';

/**
 * Where the SMTP account stands, worst news first: a failed last test outranks an
 * older verification, since mail would fail now whatever passed before.
 */
export function emailState(email: TTarsNotificationOverview['email']): EmailState {
  if (!email.configured) {
    return 'not_configured';
  }
  if (!email.is_enabled) {
    return 'disabled';
  }
  if (email.last_test_status === 'failed') {
    return 'failed';
  }
  return email.verified ? 'verified' : 'untested';
}
