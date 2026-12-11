import { describe, expect, it } from 'vitest';

import { alignRect, distributePositions } from '@/features/albums/designer/alignment';
import type { NormalizedRect } from '@/features/albums/designer/geometry';

const rect: NormalizedRect = { x: 0.2, y: 0.3, width: 0.4, height: 0.2 };

describe('frame alignment', () => {
  it('aligns to the page edges and centre on each axis', () => {
    expect(alignRect(rect, 'x', 'start')).toMatchObject({ x: 0, y: 0.3 });
    expect(alignRect(rect, 'x', 'center').x).toBeCloseTo(0.3, 10);
    expect(alignRect(rect, 'x', 'end')).toMatchObject({ x: 0.6, y: 0.3 });
    expect(alignRect(rect, 'y', 'start')).toMatchObject({ x: 0.2, y: 0 });
    expect(alignRect(rect, 'y', 'center').y).toBeCloseTo(0.4, 10);
    expect(alignRect(rect, 'y', 'end')).toMatchObject({ x: 0.2, y: 0.8 });
  });
});

describe('frame distribution', () => {
  it('equalises the gaps horizontally while keeping the outer edges', () => {
    const positions = distributePositions(
      [
        { id: 'a', x: 0, y: 0, width: 100, height: 50 },
        { id: 'b', x: 120, y: 0, width: 100, height: 50 },
        { id: 'c', x: 300, y: 0, width: 100, height: 50 },
      ],
      'x',
    );
    expect(positions.get('a')).toBe(0);
    expect(positions.get('b')).toBeCloseTo(150, 10);
    expect(positions.get('c')).toBe(300);
  });

  it('equalises the gaps vertically', () => {
    const positions = distributePositions(
      [
        { id: 'a', x: 0, y: 0, width: 50, height: 100 },
        { id: 'b', x: 0, y: 110, width: 50, height: 100 },
        { id: 'c', x: 0, y: 250, width: 50, height: 100 },
      ],
      'y',
    );
    expect(positions.get('a')).toBe(0);
    expect(positions.get('b')).toBeCloseTo(125, 10);
    expect(positions.get('c')).toBe(250);
  });

  it('needs at least three frames', () => {
    expect(
      distributePositions(
        [
          { id: 'a', x: 0, y: 0, width: 10, height: 10 },
          { id: 'b', x: 20, y: 0, width: 10, height: 10 },
        ],
        'x',
      ).size,
    ).toBe(0);
  });
});
