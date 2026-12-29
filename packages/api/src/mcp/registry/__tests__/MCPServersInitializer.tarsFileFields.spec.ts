import { MCPServersInitializer } from '~/mcp/registry/MCPServersInitializer';
import { MCPServersRegistry } from '~/mcp/registry/MCPServersRegistry';

/** The private statics the fingerprint is built from. */
type Fingerprinting = {
  configHash: (rawConfigs: object) => string;
  sortForHash: (value: unknown) => unknown;
};

/** Without the field, definitions Redis kept from before never get their file fields described. */
it('counts the description of file fields in the fingerprint of persisted definitions', () => {
  jest.spyOn(MCPServersRegistry, 'getInstance').mockReturnValue({
    getAllowedDomains: () => null,
    getAllowedAddresses: () => null,
  } as unknown as MCPServersRegistry);
  const initializer = MCPServersInitializer as unknown as Fingerprinting;
  const sorted = jest.spyOn(initializer, 'sortForHash');

  initializer.configHash({});

  expect(sorted.mock.calls[0][0]).toMatchObject({ tarsFileFields: 1 });
});
