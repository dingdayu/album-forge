export type ZOrderMode = 'front' | 'forward' | 'backward' | 'back';

/** Target index for a z-order command over an already sorted list. */
export function zOrderTargetIndex(index: number, mode: ZOrderMode, length: number): number {
  if (length <= 1) return index;
  if (mode === 'front') return length - 1;
  if (mode === 'back') return 0;
  if (mode === 'forward') return Math.min(length - 1, index + 1);
  return Math.max(0, index - 1);
}

/** Move one item in a copied array. */
export function reorderArray<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice();
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
