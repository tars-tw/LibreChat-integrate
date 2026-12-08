jest.mock('~/server/services/PermissionService', () => ({
  findPubliclyAccessibleResources: jest.fn(),
  findAccessibleResources: jest.fn(),
  hasPublicPermission: jest.fn(),
  grantPermission: jest.fn().mockResolvedValue({}),
}));

jest.mock('~/server/services/Config', () => ({
  getCachedTools: jest.fn(),
  getMCPServerTools: jest.fn(),
}));

const mongoose = require('mongoose');
const { formatTarsDuplicateStamp } = require('@librechat/api');
const { agentSchema, actionSchema } = require('@librechat/data-schemas');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { duplicateAgent } = require('../v1');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  if (!mongoose.models.Agent) {
    mongoose.model('Agent', agentSchema);
  }
  if (!mongoose.models.Action) {
    mongoose.model('Action', actionSchema);
  }
  await mongoose.connect(mongoServer.getUri());
}, 20000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer?.stop();
});

beforeEach(() => mongoose.models.Agent.deleteMany({}));

async function duplicateWith(body) {
  const userId = new mongoose.Types.ObjectId().toString();
  const agent = await mongoose.models.Agent.create({
    id: `agent_${new mongoose.Types.ObjectId()}`,
    name: '庫存驗證',
    author: userId,
    provider: 'openai',
    model: 'gpt-4',
    tools: [],
  });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const before = new Date();
  await duplicateAgent({ params: { id: agent.id }, user: { id: userId }, body }, res);
  const after = new Date();
  expect(res.status).toHaveBeenCalledWith(201);
  return { name: res.json.mock.calls[0][0].agent.name, before, after };
}

const stamps = (zone, ...dates) =>
  new Set(dates.map((date) => `庫存驗證 (${formatTarsDuplicateStamp(date, zone)})`));

describe('duplicateAgentHandler — copy name stamp', () => {
  it('stamps the copy in the time zone the browser sent', async () => {
    const zone = 'Pacific/Kiritimati';
    const { name, before, after } = await duplicateWith({ timeZone: zone });
    expect(name).toMatch(/^庫存驗證 \(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}\)$/);
    expect(stamps(zone, before, after)).toContain(name);
    expect(stamps(undefined, before, after)).not.toContain(name);
  });

  it('falls back to the server time zone without one', async () => {
    const { name, before, after } = await duplicateWith(undefined);
    expect(stamps(undefined, before, after)).toContain(name);
  });
});
