import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import type { TTarsTokenUser } from 'librechat-data-provider';
import type { ReportFilterState } from './Report';
import { useTarsTokenPrepareDataQuery } from '~/data-provider';
import { TokenReport, recentPersonFilters } from './Report';
import { useLocalize } from '~/hooks';
import Defaults from './Defaults';
import Quotas from './Quotas';

/** `TabsContent` ships with `mt-2 p-6`; each panel owns its own spacing instead. */
const TAB_PANEL = 'mt-3 p-0';

type TokenTab = 'report' | 'quotas' | 'defaults';

/**
 * Token quota administration and reporting (Token 配額與報表). The report leads
 * — what was actually spent — and the two quota tabs behind it are the layers
 * pwc_tars resolves in order: a person's own quota, then the per-provider
 * default beneath it. Groups are only a way to pick people in the quota form.
 * A person's usage figure on the quota tab opens their report here, already
 * searched, so the two numbers can be read side by side; picking a tab by hand
 * opens the report fresh, as it always has.
 */
export default function TokenQuotaManager() {
  const localize = useLocalize();
  const optionsQuery = useTarsTokenPrepareDataQuery();
  const [tab, setTab] = useState<TokenTab>('report');
  const [reportRequest, setReportRequest] = useState<{
    id: number;
    filters: ReportFilterState;
  } | null>(null);

  const openPersonReport = (person: TTarsTokenUser) => {
    setReportRequest((prev) => ({ id: (prev?.id ?? 0) + 1, filters: recentPersonFilters(person) }));
    setTab('report');
  };

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(value as TokenTab);
        setReportRequest(null);
      }}
    >
      <TabsList variant="underline">
        <TabsTrigger value="report" variant="underline">
          {localize('com_ui_tars_report_tab')}
        </TabsTrigger>
        <TabsTrigger value="quotas" variant="underline">
          {localize('com_ui_tars_quota_tab_users')}
        </TabsTrigger>
        <TabsTrigger value="defaults" variant="underline">
          {localize('com_ui_tars_quota_tab_defaults')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="report" className={TAB_PANEL}>
        <TokenReport
          key={reportRequest?.id ?? 0}
          options={optionsQuery.data}
          initial={reportRequest?.filters ?? null}
        />
      </TabsContent>

      <TabsContent value="quotas" className={TAB_PANEL}>
        <Quotas options={optionsQuery.data} onOpenPersonReport={openPersonReport} />
      </TabsContent>

      <TabsContent value="defaults" className={TAB_PANEL}>
        <Defaults />
      </TabsContent>
    </Tabs>
  );
}
