import type { FrameDetail } from '@/lib/albums/types';

import type { NormalizedRect } from './geometry';

export type AlignAxis = 'x' | 'y';
export type AlignMode = 'start' | 'center' | 'end';

/** Move a normalized rectangle to a page edge or centre on one axis. */
export function alignRect(rect: NormalizedRect, axis: AlignAxis, mode: AlignMode): NormalizedRect {
  if (axis === 'x') {
    const x = mode === 'start' ? 0 : mode === 'center' ? (1 - rect.width) / 2 : 1 - rect.width;
    return { ...rect, x };
  }
  const y = mode === 'start' ? 0 : mode === 'center' ? (1 - rect.height) / 2 : 1 - rect.height;
  return { ...rect, y };
}

type DistributableFrame = Pick<FrameDetail, 'id' | 'x' | 'y' | 'width' | 'height'>;

/**
 * Equal-gap distribution along one axis.
 *
 * The first and last frames keep their outer edges; frames between them are
 * placed so the gaps are equal. A negative gap is allowed when the frames
 * overlap, which keeps the whole group inside the original span.
 */
export function distributePositions(
  frames: readonly DistributableFrame[],
  axis: AlignAxis,
): Map<string, number> {
  const positions = new Map<string, number>();
  if (frames.length < 3) return positions;

  const sorted = frames.toSorted((left, right) =>
    axis === 'x' ? left.x - right.x : left.y - right.y,
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return positions;

  const size = (frame: DistributableFrame): number => (axis === 'x' ? frame.width : frame.height);
  const startEdge = axis === 'x' ? first.x : first.y;
  const endEdge = axis === 'x' ? last.x + last.width : last.y + last.height;
  const totalSize = sorted.reduce((total, frame) => total + size(frame), 0);
  const gap = (endEdge - startEdge - totalSize) / (sorted.length - 1);

  let cursor = startEdge;
  for (const frame of sorted) {
    positions.set(frame.id, cursor);
    cursor += size(frame) + gap;
  }
  return positions;
}
