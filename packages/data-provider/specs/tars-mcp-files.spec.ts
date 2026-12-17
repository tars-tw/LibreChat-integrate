import { tarsConfigSchema } from '../src/tars';

describe('tars.mcpFiles.links', () => {
  it('fetches links from every host by default', () => {
    expect(tarsConfigSchema.parse({}).mcpFiles.links).toEqual({
      enabled: true,
      allowedDomains: [],
      allowedAddresses: [],
      maxLinks: 5,
    });
  });

  it('takes the hosts, the exempt addresses and the per-result cap from librechat.yaml', () => {
    const { links } = tarsConfigSchema.parse({
      mcpFiles: {
        links: {
          allowedDomains: [' reports.example.com ', '*.corp.example.com'],
          allowedAddresses: ['10.0.0.5:443'],
          maxLinks: 2,
        },
      },
    }).mcpFiles;
    expect(links).toEqual({
      enabled: true,
      allowedDomains: ['reports.example.com', '*.corp.example.com'],
      allowedAddresses: ['10.0.0.5:443'],
      maxLinks: 2,
    });
    expect(() => tarsConfigSchema.parse({ mcpFiles: { links: { maxLinks: 50 } } })).toThrow();
  });
});
