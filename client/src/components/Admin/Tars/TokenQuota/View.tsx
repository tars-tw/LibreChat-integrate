import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTarsTokenPrepareDataQuery } from '~/data-provider';
import { useLocalize, useHasTarsRouteAccess } from '~/hooks';
import { TokenReport, recentPersonFilters } from './Report';
import { personFromReportState } from './helpers';
import TarsPage from '../Page';

/**
 * The report itself. Token 額度設定 sends a person here through router state, which
 * opens on their last 30 days already searched; each such arrival starts fresh.
 */
function Report() {
  const location = useLocation();
  const optionsQuery = useTarsTokenPrepareDataQuery();
  const initial = useMemo(() => {
    const person = personFromReportState(location.state);
    return person == null ? null : recentPersonFilters(person);
  }, [location.state]);

  return <TokenReport key={location.key} options={optionsQuery.data} initial={initial} />;
}

/** Token 稽核: the token usage report. Quotas are set on Token 額度設定. */
export default function TokenQuotaView() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const hasAccess = useHasTarsRouteAccess();

  if (!hasAccess) {
    navigate('/c/new', { replace: true });
    return null;
  }

  return (
    <TarsPage title={localize('com_ui_tars_nav_audit_tokens')}>
      <Report />
    </TarsPage>
  );
}
