import { describe, expect, it } from 'vitest';
import { collectDescendantIds, wouldCreateHierarchyCycle } from '../src/modules/employees/cycle.js';

describe('wouldCreateHierarchyCycle', () => {
  it('detects self-reporting cycle', () => {
    const map = new Map<string, string | null>([['a', null]]);
    expect(wouldCreateHierarchyCycle('a', 'a', map)).toBe(true);
  });

  it('detects indirect cycle (a -> b -> c -> a)', () => {
    const map = new Map<string, string | null>([
      ['a', null],
      ['b', 'a'],
      ['c', 'b'],
    ]);
    expect(wouldCreateHierarchyCycle('a', 'c', map)).toBe(true);
  });

  it('allows valid non-cyclic reporting line', () => {
    const map = new Map<string, string | null>([
      ['ceo', null],
      ['vp', 'ceo'],
      ['eng', 'vp'],
      ['other', 'ceo'],
    ]);
    expect(wouldCreateHierarchyCycle('eng', 'other', map)).toBe(false);
    expect(wouldCreateHierarchyCycle('eng', null, map)).toBe(false);
  });
});

describe('collectDescendantIds', () => {
  it('collects direct and full subtree descendants', () => {
    const children = new Map<string, string[]>([
      ['ceo', ['vp1', 'vp2']],
      ['vp1', ['mgr1']],
      ['mgr1', ['ic1', 'ic2']],
    ]);

    expect(collectDescendantIds('ceo', children, 1)).toEqual(['vp1', 'vp2']);
    expect(collectDescendantIds('ceo', children)).toEqual(['vp1', 'vp2', 'mgr1', 'ic1', 'ic2']);
  });
});
