import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import { FileExtensionsManager } from '../FileExtensions';
import SysConfigManager from './Manager';
import { useLocalize } from '~/hooks';

const PARAMETERS = 'parameters';
const FILE_FORMATS = 'file-formats';

/** pwc_tars's parameters and the upload formats admins add; `?tab=` keeps the open one on reload. */
export default function SysConfigTabs() {
  const localize = useLocalize();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === FILE_FORMATS ? FILE_FORMATS : PARAMETERS;

  const openTab = (next: string) =>
    setSearchParams(next === FILE_FORMATS ? { tab: FILE_FORMATS } : {}, { replace: true });

  return (
    <Tabs value={tab} onValueChange={openTab}>
      <TabsList variant="underline">
        <TabsTrigger value={PARAMETERS} variant="underline">
          {localize('com_ui_tars_sys_config_tab_parameters')}
        </TabsTrigger>
        <TabsTrigger value={FILE_FORMATS} variant="underline">
          {localize('com_ui_tars_sys_config_tab_formats')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value={PARAMETERS} flush className="mt-4">
        <SysConfigManager />
      </TabsContent>

      <TabsContent value={FILE_FORMATS} flush className="mt-4">
        <FileExtensionsManager />
      </TabsContent>
    </Tabs>
  );
}
