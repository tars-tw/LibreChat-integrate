import { useNavigate } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import type { TTarsTokenUser } from 'librechat-data-provider';
import { TOKEN_REPORT_PATH, TOKEN_REPORT_MENU_KEY, personReportState } from './helpers';
import { useTarsTokenPrepareDataQuery } from '~/data-provider';
import { useLocalize, useTarsAdminAccess } from '~/hooks';
import Defaults from './Defaults';
import Quotas from './Quotas';

/** `TabsContent` ships with `mt-2 p-6`; each panel owns its own spacing instead. */
const TAB_PANEL = 'mt-3 p-0';

/**
 * Token quota settings (Token 額度設定): the two layers pwc_tars resolves in order,
 * a person's own quota, then the per-provider default beneath it. Groups are only a
 * way to pick people in the quota form. A person's usage figure opens their report
 * on Token 稽核, already searched, for someone who may read that page; anyone else
 * sees the figure alone.
 */
export default function TokenQuotaManager() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { hasKey } = useTarsAdminAccess();
  const optionsQuery = useTarsTokenPrepareDataQuery();

  const openPersonReport = (person: TTarsTokenUser) =>
    navigate(TOKEN_REPORT_PATH, { state: personReportState(person) });

  return (
    <Tabs defaultValue="quotas">
      <TabsList variant="underline">
        <TabsTrigger value="quotas" variant="underline">
          {localize('com_ui_tars_quota_tab_users')}
        </TabsTrigger>
        <TabsTrigger value="defaults" variant="underline">
          {localize('com_ui_tars_quota_tab_defaults')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="quotas" className={TAB_PANEL}>
        <Quotas
          options={optionsQuery.data}
          onOpenPersonReport={hasKey(TOKEN_REPORT_MENU_KEY) ? openPersonReport : undefined}
        />
      </TabsContent>

      <TabsContent value="defaults" className={TAB_PANEL}>
        <Defaults />
      </TabsContent>
    </Tabs>
  );
}
