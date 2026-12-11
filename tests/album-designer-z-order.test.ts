import { describe, expect, it } from 'vitest';

import { reorderArray, zOrderTargetIndex } from '@/features/albums/designer/z-order';

describe('z-order helpers', () => {
  it('maps commands to list positions', () => {
    expect(zOrderTargetIndex(1, 'front', 3)).toBe(2);
    expect(zOrderTargetIndex(1, 'back', 3)).toBe(0);
    expect(zOrderTargetIndex(1, 'forward', 3)).toBe(2);
    expect(zOrderTargetIndex(1, 'backward', 3)).toBe(0);
    expect(zOrderTargetIndex(0, 'backward', 3)).toBe(0);
    expect(zOrderTargetIndex(2, 'forward', 3)).toBe(2);
  });

  it('moves an item without mutating the input', () => {
    const items = ['a', 'b', 'c'];
    expect(reorderArray(items, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(items).toEqual(['a', 'b', 'c']);
  });
});
