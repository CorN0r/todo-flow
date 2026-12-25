import { describe, expect, it } from 'vitest';
import {
  computeCompactOverlayOffsetY,
  resolveKeyboardInsertionSlot,
  resolveVerticalInsertionSlot,
  slotIndexToTargetIndex,
  type VerticalItemRect,
} from '../../lib/listDragInsertion';

// Layout: A (56px), B (260px expanded subtask card), C (56px), D (56px) with 6px gaps.
const VARIABLE_HEIGHT_RECTS: VerticalItemRect[] = [
  { id: 'a', top: 0, bottom: 56, height: 56, left: 0, right: 600 },
  { id: 'b', top: 62, bottom: 322, height: 260, left: 0, right: 600 },
  { id: 'c', top: 328, bottom: 384, height: 56, left: 0, right: 600 },
  { id: 'd', top: 390, bottom: 446, height: 56, left: 0, right: 600 },
];

describe('resolveVerticalInsertionSlot', () => {
  it('crosses an adjacent tall subtask card after 64px without waiting for half of 260px', () => {
    // Dragging A (index 0) down over B (index 1, 260px tall, top=62)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 20, // over A itself
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();

    // Gap between A and B -> slot 1 (no-op for activeIndex 0)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 59,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();

    // Top 63px of B -> still in no-op grace zone (easy to abort)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 120,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();

    // Past 64px into B (62 + 64 = 126) -> cleanly targets slot 2 (below B)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 126,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBe(2);

    // Gap between B and C (322..328) -> stays slot 2 with zero flicker
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 325,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBe(2);

    // Top half of C -> still slot 2 (continuous transition)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 340,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBe(2);

    // Bottom half of C -> slot 3 (below C)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 370,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBe(3);

    // Below last card D -> slot 4
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 460,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBe(4);
  });

  it('crosses an adjacent tall subtask card symmetrically when dragging upward', () => {
    // Dragging C (index 2) up over B (index 1, bottom=322)
    // Within 64px of B's bottom -> no-op
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 270,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 2,
      }),
    ).toBeNull();

    // Past 64px up from B's bottom (322 - 64 = 258) -> targets slot 1 (above B)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 258,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 2,
      }),
    ).toBe(1);

    // Gap between A and B -> stays slot 1
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 59,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 2,
      }),
    ).toBe(1);

    // Top half of A -> slot 0
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 12,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 2,
      }),
    ).toBe(0);
  });

  it('uses the exact midpoint when dragging a non-adjacent card over a tall card', () => {
    // Dragging D (index 3) over B (index 1, midpoint = 62 + 130 = 192)
    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 210,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 3,
      }),
    ).toBe(2);

    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 180,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 3,
      }),
    ).toBe(1);
  });

  it('returns null when dragged far outside horizontal or vertical cancel bounds', () => {
    expect(
      resolveVerticalInsertionSlot({
        pointerX: -200,
        pointerY: 200,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();

    expect(
      resolveVerticalInsertionSlot({
        pointerX: 800,
        pointerY: 200,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();

    expect(
      resolveVerticalInsertionSlot({
        pointerX: 200,
        pointerY: 600,
        rects: VARIABLE_HEIGHT_RECTS,
        activeIndex: 0,
      }),
    ).toBeNull();
  });
});

describe('resolveKeyboardInsertionSlot & slotIndexToTargetIndex', () => {
  it('resolves keyboard drag slots cleanly', () => {
    expect(resolveKeyboardInsertionSlot(0, 1, 4)).toBe(2);
    expect(resolveKeyboardInsertionSlot(2, 1, 4)).toBe(1);
    expect(resolveKeyboardInsertionSlot(1, 1, 4)).toBeNull();
  });

  it('maps insertion slots to exact arrayMove destination indices', () => {
    expect(slotIndexToTargetIndex(0, 0, 4)).toBeNull();
    expect(slotIndexToTargetIndex(0, 1, 4)).toBeNull();
    expect(slotIndexToTargetIndex(0, 2, 4)).toBe(1);
    expect(slotIndexToTargetIndex(0, 4, 4)).toBe(3);
    expect(slotIndexToTargetIndex(3, 1, 4)).toBe(1);
    expect(slotIndexToTargetIndex(3, 0, 4)).toBe(0);
    expect(slotIndexToTargetIndex(2, 2, 4)).toBeNull();
    expect(slotIndexToTargetIndex(2, 3, 4)).toBeNull();
  });
});

describe('computeCompactOverlayOffsetY', () => {
  it('preserves 1:1 grab point when grabbing inside the card header', () => {
    expect(computeCompactOverlayOffsetY(120, 100)).toBe(0);
    expect(computeCompactOverlayOffsetY(148, 100)).toBe(0);
  });

  it('re-anchors the compact overlay under the pointer if grabbed deep in an expanded card', () => {
    expect(computeCompactOverlayOffsetY(260, 100)).toBe(136);
  });
});
