import { useNavigate } from 'react-router-dom';
import { useLocalize, useHasTarsRouteAccess } from '~/hooks';
import NotificationsManager from './Manager';
import TarsPage from '../Page';

/** Full-page notification settings (通知設定): channels, rules, templates and delivery records. */
export default function NotificationsView() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const hasAccess = useHasTarsRouteAccess();

  if (!hasAccess) {
    navigate('/c/new', { replace: true });
    return null;
  }

  return (
    <TarsPage title={localize('com_ui_tars_nav_notifications')}>
      <NotificationsManager />
    </TarsPage>
  );
}
