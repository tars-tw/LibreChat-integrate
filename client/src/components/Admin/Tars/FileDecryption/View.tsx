import { Navigate } from 'react-router-dom';
import { useHasTarsRouteAccess, useLocalize } from '~/hooks';
import FileDecryptionManager from './Manager';
import TarsPage from '../Page';

/** Full-page pwc_tars enterprise file decryption configuration (檔案解密設定). */
export default function FileDecryptionView() {
  const localize = useLocalize();
  const hasAccess = useHasTarsRouteAccess();

  if (!hasAccess) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <TarsPage title={localize('com_ui_tars_nav_file_decryption')}>
      <FileDecryptionManager />
    </TarsPage>
  );
}
