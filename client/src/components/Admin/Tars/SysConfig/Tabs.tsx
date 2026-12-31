import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import { FileExtensionsManager } from '../FileExtensions';
import ToolMemorySettings from './ToolMemory';
import SysConfigManager from './Manager';
import { useLocalize } from '~/hooks';

const PARAMETERS = 'parameters';
const FILE_FORMATS = 'file-formats';
const TOOL_MEMORY = 'tool-memory';

function resolveTab(rawTab: string | null): string {
  if (rawTab === FILE_FORMATS) {
    return FILE_FORMATS;
  }
  if (rawTab === TOOL_MEMORY) {
    return TOOL_MEMORY;
  }
  return PARAMETERS;
}

/** pwc_tars's parameters, upload formats, and Tool Memory settings; `?tab=` keeps the open one on reload. */
export default function SysConfigTabs() {
  const localize = useLocalize();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = resolveTab(searchParams.get('tab'));

  const openTab = (next: string) =>
    setSearchParams(next === PARAMETERS ? {} : { tab: next }, { replace: true });

  return (
    <Tabs value={tab} onValueChange={openTab}>
      <TabsList variant="underline">
        <TabsTrigger value={PARAMETERS} variant="underline">
          {localize('com_ui_tars_sys_config_tab_parameters')}
        </TabsTrigger>
        <TabsTrigger value={FILE_FORMATS} variant="underline">
          {localize('com_ui_tars_sys_config_tab_formats')}
        </TabsTrigger>
        <TabsTrigger value={TOOL_MEMORY} variant="underline">
          {localize('com_ui_tars_sys_config_tab_tool_memory')}
        </TabsTrigger>
      </TabsList>

      <TabsContent value={PARAMETERS} flush className="mt-4">
        <SysConfigManager />
      </TabsContent>

      <TabsContent value={FILE_FORMATS} flush className="mt-4">
        <FileExtensionsManager />
      </TabsContent>

      <TabsContent value={TOOL_MEMORY} flush className="mt-4">
        <ToolMemorySettings />
      </TabsContent>
    </Tabs>
  );
}
