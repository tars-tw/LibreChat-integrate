import type { DesignerMcpListing } from './tools';
import { captureJson, createDesignerToolLister } from './tools';

describe('existing tools lister', () => {
  it('keeps what a handler sends, with the status it set', async () => {
    const { res, sent } = captureJson<{ message: string }>();
    res.status(503).json({ message: 'busy' });
    expect(await sent).toEqual({ status: 503, body: { message: 'busy' } });
  });

  it('lists each server with the key an agent binds a tool by', async () => {
    const body: DesignerMcpListing = {
      servers: {
        tars_erp: {
          tools: [
            { name: 'get_order', pluginKey: 'get_order_mcp_tars_erp', description: '查訂單' },
          ],
        },
        workflow_ab12cd34: {
          tools: [{ name: 'flow_1', pluginKey: 'flow_1_mcp_workflow_ab12cd34', title: '請假流程' }],
        },
      },
    };
    const list = createDesignerToolLister<object>({
      listMcpTools: async () => ({ status: 200, body }),
      listServerTitles: async () => ({ tars_erp: 'ERP', workflow_ab12cd34: '人資流程' }),
    });

    expect(await list({})).toEqual([
      {
        name: 'tars_erp',
        title: 'ERP',
        workflow: false,
        tools: [{ key: 'get_order_mcp_tars_erp', name: 'get_order', description: '查訂單' }],
      },
      {
        name: 'workflow_ab12cd34',
        title: '人資流程',
        workflow: true,
        tools: [{ key: 'flow_1_mcp_workflow_ab12cd34', name: '請假流程', description: '' }],
      },
    ]);
  });

  it('falls back to server names when titles cannot be read, and fails when the listing does', async () => {
    const untitled = createDesignerToolLister<object>({
      listMcpTools: async () => ({ status: 200, body: { servers: { tars_erp: { tools: [] } } } }),
      listServerTitles: async () => {
        throw new Error('registry down');
      },
    });
    expect(await untitled({})).toMatchObject([{ name: 'tars_erp', title: 'tars_erp' }]);

    const failing = createDesignerToolLister<object>({
      listMcpTools: async () => ({ status: 503, body: { message: 'catalog at capacity' } }),
      listServerTitles: async () => ({}),
    });
    await expect(failing({})).rejects.toThrow('catalog at capacity');
  });
});
