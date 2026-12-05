import { errorStatus, grantableKnowledgeBases, hiddenGrantCount } from '../helpers';

const bases = [
  { id: 'kb-a', name: 'A' },
  { id: 'kb-b', name: 'B' },
];

describe('grantableKnowledgeBases', () => {
  it('offers every knowledge base when the list names no scope (an admin)', () => {
    expect(grantableKnowledgeBases(bases, undefined)).toBe(bases);
  });

  it('offers only the knowledge bases the scope names', () => {
    expect(grantableKnowledgeBases(bases, ['kb-b', 'kb-gone'])).toEqual([
      { id: 'kb-b', name: 'B' },
    ]);
    expect(grantableKnowledgeBases(bases, [])).toEqual([]);
  });
});

describe('hiddenGrantCount', () => {
  it('reads the withheld grants, none when the list sent no count', () => {
    expect(hiddenGrantCount({ hidden_km_count: 2 })).toBe(2);
    expect(hiddenGrantCount({})).toBe(0);
  });
});

describe('errorStatus', () => {
  it('reads the status a failed request answered with', () => {
    expect(errorStatus({ response: { status: 403 } })).toBe(403);
  });

  it('is undefined when the request never got an answer', () => {
    expect(errorStatus(new Error('Network Error'))).toBeUndefined();
    expect(errorStatus(undefined)).toBeUndefined();
  });
});
