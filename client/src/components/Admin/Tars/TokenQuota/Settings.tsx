import { useNavigate } from 'react-router-dom';
import { useLocalize, useHasTarsRouteAccess } from '~/hooks';
import TokenQuotaManager from './Manager';
import TarsPage from '../Page';

/** Token 額度設定: personal quotas and the per-provider defaults beneath them. */
export default function TokenQuotaSettingsView() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const hasAccess = useHasTarsRouteAccess();

  if (!hasAccess) {
    navigate('/c/new', { replace: true });
    return null;
  }

  return (
    <TarsPage title={localize('com_ui_tars_nav_token_quotas')}>
      <TokenQuotaManager />
    </TarsPage>
  );
}
