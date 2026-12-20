import { compareModelNames } from '../models';

describe('compareModelNames', () => {
  it('lists the newest version first, reading version numbers as numbers', () => {
    const models = [
      'gpt-5.6-sol',
      'gpt-5.4-mini',
      'gpt-4.1-mini',
      'gpt-6-luna',
      'gpt-5.5',
      'gpt-6-sol',
      'gpt-5.4',
      'gpt-5.6-terra',
      'gpt-6-astra',
      'gpt-6.1-sol',
    ];

    expect([...models].sort(compareModelNames)).toEqual([
      'gpt-6.1-sol',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-6-astra',
      'gpt-5.6-terra',
      'gpt-5.6-sol',
      'gpt-5.5',
      'gpt-5.4-mini',
      'gpt-5.4',
      'gpt-4.1-mini',
    ]);
  });

  it('puts a two-digit version ahead of a one-digit one', () => {
    expect(['gemini-9-pro', 'gemini-10-pro'].sort(compareModelNames)).toEqual([
      'gemini-10-pro',
      'gemini-9-pro',
    ]);
  });
});
