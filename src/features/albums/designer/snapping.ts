/**
 * Snapping helpers for the designer canvas.
 *
 * Boxes and guides are in millimetres. The caller passes the desired box after
 * the pointer move and the candidate alignment lines from the page, frames and
 * other text boxes; the result is the box moved onto the closest line per axis.
 */

export interface BoxMm {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  positionMm: number;
}

export interface SnapTargets {
  x: readonly number[];
  y: readonly number[];
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

interface NearestSnap {
  delta: number;
  target: number;
}

function anchorsX(box: BoxMm): number[] {
  return [box.x, box.x + box.width / 2, box.x + box.width];
}

function anchorsY(box: BoxMm): number[] {
  return [box.y, box.y + box.height / 2, box.y + box.height];
}

function nearestSnap(
  anchors: readonly number[],
  targets: readonly number[],
  thresholdMm: number,
): NearestSnap | null {
  if (!Number.isFinite(thresholdMm) || thresholdMm <= 0) return null;
  let nearest: NearestSnap | null = null;
  for (const anchor of anchors) {
    for (const target of targets) {
      const delta = target - anchor;
      if (Math.abs(delta) > thresholdMm) continue;
      if (nearest === null || Math.abs(delta) < Math.abs(nearest.delta)) {
        nearest = { delta, target };
      }
    }
  }
  return nearest;
}

/** Snap a single edge to the closest target line. */
export function snapEdge(
  valueMm: number,
  targets: readonly number[],
  thresholdMm: number,
  axis: 'x' | 'y',
): { value: number; guide: SnapGuide | null } {
  if (!Number.isFinite(thresholdMm) || thresholdMm <= 0) {
    return { value: valueMm, guide: null };
  }
  let bestDelta = 0;
  let bestTarget: number | null = null;
  for (const target of targets) {
    const delta = target - valueMm;
    if (Math.abs(delta) > thresholdMm) continue;
    if (bestTarget === null || Math.abs(delta) < Math.abs(bestDelta)) {
      bestDelta = delta;
      bestTarget = target;
    }
  }
  return bestTarget === null
    ? { value: valueMm, guide: null }
    : { value: valueMm + bestDelta, guide: { axis, positionMm: bestTarget } };
}

/**
 * Move a box onto the closest vertical and horizontal alignment line.
 *
 * Edge and centre anchors are compared independently per axis, so a text box
 * can snap its centre to a frame centre while its top edge snaps to the page
 * margin. A guide is returned for each axis that snapped.
 */
export function snapBoxToTargets(
  box: BoxMm,
  targets: SnapTargets,
  thresholdMm: number,
): SnapResult {
  const xSnap = nearestSnap(anchorsX(box), targets.x, thresholdMm);
  const ySnap = nearestSnap(anchorsY(box), targets.y, thresholdMm);
  const guides: SnapGuide[] = [];
  if (xSnap) guides.push({ axis: 'x', positionMm: xSnap.target });
  if (ySnap) guides.push({ axis: 'y', positionMm: ySnap.target });
  return {
    x: box.x + (xSnap?.delta ?? 0),
    y: box.y + (ySnap?.delta ?? 0),
    guides,
  };
}
