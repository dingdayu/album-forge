import { describe, expect, it } from 'vitest';

import { snapBoxToTargets, snapEdge } from '@/features/albums/designer/snapping';

describe('designer snapping', () => {
  it('snaps the left edge to a guide', () => {
    const result = snapBoxToTargets(
      { x: 1.4, y: 40, width: 100, height: 50 },
      { x: [0, 165, 330], y: [0, 169.5, 339] },
      2,
    );
    expect(result.x).toBeCloseTo(0, 10);
    expect(result.y).toBe(40);
    expect(result.guides).toEqual([{ axis: 'x', positionMm: 0 }]);
  });

  it('snaps the centre and the bottom edge on different axes', () => {
    const result = snapBoxToTargets(
      { x: 114.5, y: 288, width: 100, height: 50 },
      { x: [0, 165, 330], y: [0, 169.5, 339] },
      2,
    );
    expect(result.x).toBeCloseTo(115, 10);
    expect(result.y).toBeCloseTo(289, 10);
    expect(result.guides).toEqual([
      { axis: 'x', positionMm: 165 },
      { axis: 'y', positionMm: 339 },
    ]);
  });

  it('uses the closest target per axis', () => {
    const result = snapBoxToTargets(
      { x: 99.5, y: 0, width: 10, height: 10 },
      { x: [100, 104], y: [0, 1] },
      3,
    );
    expect(result.x).toBeCloseTo(100, 10);
    expect(result.guides).toContainEqual({ axis: 'x', positionMm: 100 });
  });

  it('leaves the box alone when no target is within the threshold', () => {
    const result = snapBoxToTargets(
      { x: 20, y: 20, width: 20, height: 20 },
      { x: [0, 100], y: [0, 100] },
      2,
    );
    expect(result).toEqual({ x: 20, y: 20, guides: [] });
  });

  it('snaps a resized edge to the nearest guide', () => {
    expect(snapEdge(99, [100, 140], 2, 'x')).toEqual({
      value: 100,
      guide: { axis: 'x', positionMm: 100 },
    });
    expect(snapEdge(120, [100, 140], 2, 'y')).toEqual({ value: 120, guide: null });
  });

  it('does nothing when snapping is disabled', () => {
    const result = snapBoxToTargets(
      { x: 0.5, y: 0.5, width: 20, height: 20 },
      { x: [0, 100], y: [0, 100] },
      0,
    );
    expect(result).toEqual({ x: 0.5, y: 0.5, guides: [] });
  });
});
