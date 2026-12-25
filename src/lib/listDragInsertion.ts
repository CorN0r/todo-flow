export interface VerticalItemRect {
  id: string;
  top: number;
  bottom: number;
  height: number;
  left?: number;
  right?: number;
}

export interface VerticalInsertionParams {
  pointerX: number;
  pointerY: number;
  rects: readonly VerticalItemRect[];
  activeIndex: number;
  horizontalMargin?: number;
  verticalMargin?: number;
  adjacentCrossCap?: number;
}

export const DEFAULT_HORIZONTAL_CANCEL_MARGIN = 140;
export const DEFAULT_VERTICAL_CANCEL_MARGIN = 96;
export const DEFAULT_ADJACENT_CROSS_CAP = 64;
export const COMPACT_OVERLAY_ESTIMATED_HEIGHT = 48;

/**
 * Resolves the insertion slot (0..rects.length) for a static vertical list drag.
 *
 * Design properties:
 * - Zero gap flicker: inter-card gaps map continuously to the boundary slot `i`.
 * - Tall-card friendly: crossing an immediate neighbor (e.g. an expanded subtask card)
 *   caps the crossover distance at `adjacentCrossCap` (64px) instead of half of a 300px card.
 * - No misleading no-op line: returns `null` when dropping would keep the item in place
 *   (`slot === activeIndex` or `slot === activeIndex + 1`) or when dragged far outside bounds.
 */
export function resolveVerticalInsertionSlot({
  pointerX,
  pointerY,
  rects,
  activeIndex,
  horizontalMargin = DEFAULT_HORIZONTAL_CANCEL_MARGIN,
  verticalMargin = DEFAULT_VERTICAL_CANCEL_MARGIN,
  adjacentCrossCap = DEFAULT_ADJACENT_CROSS_CAP,
}: VerticalInsertionParams): number | null {
  const count = rects.length;
  if (count <= 1 || activeIndex < 0 || activeIndex >= count) return null;

  const first = rects[0];
  const last = rects[count - 1];

  if (pointerY < first.top - verticalMargin || pointerY > last.bottom + verticalMargin) {
    return null;
  }

  let minLeft = Infinity;
  let maxRight = -Infinity;
  for (const r of rects) {
    if (typeof r.left === 'number' && r.left < minLeft) minLeft = r.left;
    if (typeof r.right === 'number' && r.right > maxRight) maxRight = r.right;
  }
  if (Number.isFinite(minLeft) && Number.isFinite(maxRight)) {
    if (pointerX < minLeft - horizontalMargin || pointerX > maxRight + horizontalMargin) {
      return null;
    }
  }

  let rawSlot: number | null = null;

  if (pointerY <= first.top) {
    rawSlot = 0;
  } else if (pointerY >= last.bottom) {
    rawSlot = count;
  } else {
    for (let i = 0; i < count; i += 1) {
      const rect = rects[i];
      if (pointerY < rect.top) {
        // Pointer sits inside the gap between card i-1 and card i.
        rawSlot = i;
        break;
      }
      if (pointerY <= rect.bottom) {
        if (i === activeIndex) {
          return null;
        }
        if (i === activeIndex + 1) {
          const threshold = rect.top + Math.min(rect.height * 0.5, adjacentCrossCap);
          rawSlot = pointerY >= threshold ? i + 1 : i;
        } else if (i === activeIndex - 1) {
          const threshold = rect.bottom - Math.min(rect.height * 0.5, adjacentCrossCap);
          rawSlot = pointerY <= threshold ? i : i + 1;
        } else {
          const midpoint = rect.top + rect.height * 0.5;
          rawSlot = pointerY < midpoint ? i : i + 1;
        }
        break;
      }
    }
  }

  if (rawSlot === null || rawSlot === activeIndex || rawSlot === activeIndex + 1) {
    return null;
  }
  return rawSlot;
}

/**
 * Resolves the insertion slot for keyboard sorting based on the active and hovered indices.
 */
export function resolveKeyboardInsertionSlot(
  activeIndex: number,
  overIndex: number,
  count: number,
): number | null {
  if (count <= 1 || activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
    return null;
  }
  const rawSlot = overIndex > activeIndex ? overIndex + 1 : overIndex;
  if (rawSlot === activeIndex || rawSlot === activeIndex + 1) return null;
  return rawSlot;
}

/**
 * Converts a boundary insertion slot (0..N) into the destination index for `arrayMove`.
 * Returns `null` when the move is a no-op.
 */
export function slotIndexToTargetIndex(
  activeIndex: number,
  slotIndex: number | null,
  count: number,
): number | null {
  if (slotIndex === null || activeIndex < 0 || activeIndex >= count) return null;
  if (slotIndex < 0 || slotIndex > count) return null;
  if (slotIndex === activeIndex || slotIndex === activeIndex + 1) return null;
  return slotIndex > activeIndex ? slotIndex - 1 : slotIndex;
}

/**
 * Preserves the exact 1:1 pointer grab point when grabbing a card's main header,
 * while gently re-anchoring a compact overlay under the pointer if the user grabbed
 * below the header inside a tall expanded subtask card.
 */
export function computeCompactOverlayOffsetY(
  initialPointerY: number | null,
  initialRectTop: number | null,
  compactHeight = COMPACT_OVERLAY_ESTIMATED_HEIGHT,
): number {
  if (initialPointerY === null || initialRectTop === null) return 0;
  const grabOffset = initialPointerY - initialRectTop;
  if (grabOffset <= compactHeight) return 0;
  return grabOffset - compactHeight * 0.5;
}
