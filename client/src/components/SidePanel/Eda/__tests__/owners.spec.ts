import { tarsEdaOwners, pickTarsEdaOwner } from '../owners';

const on = JSON.stringify({ 'plugin:eda_pdf_to_netlist': { enabled: true } });
const screens = (records: boolean, rules: boolean) => ({ records, rules, files: records });

describe('tarsEdaOwners', () => {
  const brains = [
    { id: 100, name: '通用腦', domain_functions: '{}' },
    { id: 254, name: '電路圖轉換助手', domain_functions: on },
  ];
  const agents = [
    { id: 'agent_a', name: '電路圖 Agent', features: screens(true, false) },
    { id: 'agent_b', name: '只有規則', features: screens(false, true) },
    { id: 'agent_c', name: '一般', features: screens(false, false) },
  ];

  it('lists the agents that show a screen, then the brains that switch one on', () => {
    expect(tarsEdaOwners(brains, agents).map((owner) => [owner.kind, owner.id])).toEqual([
      ['agent', 'agent_a'],
      ['agent', 'agent_b'],
      ['brain', '254'],
    ]);
  });

  it('keeps the screens the server gave each agent', () => {
    const [convert, rules] = tarsEdaOwners([], agents);
    expect(convert.features).toEqual({ records: true, rules: false, files: true });
    expect(rules.features).toEqual({ records: false, rules: true, files: false });
  });

  it('lists nothing before the brains and agents have loaded', () => {
    expect(tarsEdaOwners(undefined, undefined)).toEqual([]);
  });
});

describe('pickTarsEdaOwner', () => {
  const owners = tarsEdaOwners(
    [{ id: 254, name: '電路圖轉換助手', domain_functions: on }],
    [{ id: 'agent_a', name: 'A', features: screens(true, false) }],
  );

  it('takes the first wanted owner that is offered', () => {
    expect(pickTarsEdaOwner(owners, [null, 'agent_gone', '254'])?.id).toBe('254');
    expect(pickTarsEdaOwner(owners, ['agent_a', '254'])?.id).toBe('agent_a');
  });

  it('falls back to the first owner, and to none when there is none', () => {
    expect(pickTarsEdaOwner(owners, ['100'])?.id).toBe('agent_a');
    expect(pickTarsEdaOwner([], ['254'])).toBeUndefined();
  });
});
