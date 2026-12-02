import { describe, it, expect } from 'vitest';
import {
  clampPosition,
  computeDrawerExpandedPosition,
  computeDrawerHandlePosition,
  computeExpandedPosition,
  computePillPosition,
  detectDockEdge,
  snapPosition,
  type Bounds,
  type Position,
} from '../../lib/windowGeometry';

const SCREEN: Bounds = { left: 0, top: 0, right: 1920, bottom: 1080, scale: 1 };

function scaledScreen(scale: number): Bounds {
  return {
    left: 0,
    top: 0,
    right: 1920 / scale,
    bottom: 1080 / scale,
    scale,
  };
}

describe('window geometry', () => {
  describe('clampPosition', () => {
    it('keeps a window fully inside the screen', () => {
      const pos: Position = { x: 100, y: 100 };
      expect(clampPosition(pos, 300, 420, SCREEN)).toEqual(pos);
    });

    it('clamps a window exceeding the right edge', () => {
      const pos: Position = { x: 1800, y: 100 };
      expect(clampPosition(pos, 300, 420, SCREEN)).toEqual({ x: 1920 - 300 - 8, y: 100 });
    });

    it('clamps a window exceeding the bottom edge', () => {
      const pos: Position = { x: 100, y: 900 };
      expect(clampPosition(pos, 300, 420, SCREEN)).toEqual({ x: 100, y: 1080 - 420 - 8 });
    });

    it('clamps a window exceeding the top-left corner', () => {
      const pos: Position = { x: -50, y: -30 };
      expect(clampPosition(pos, 300, 420, SCREEN)).toEqual({ x: 8, y: 8 });
    });

    it('handles scaled monitors by using logical bounds', () => {
      const bounds = scaledScreen(1.5);
      const pos: Position = { x: bounds.right - 10, y: bounds.bottom - 10 };
      expect(clampPosition(pos, 60, 60, bounds)).toEqual({
        x: bounds.right - 60 - 8,
        y: bounds.bottom - 60 - 8,
      });
    });
  });

  describe('snapPosition', () => {
    it('snaps to the left edge within threshold', () => {
      const pos: Position = { x: 25, y: 100 };
      expect(snapPosition(pos, 60, 60, SCREEN)).toEqual({ x: 8, y: 100 });
    });

    it('snaps to the right edge within threshold', () => {
      const pos: Position = { x: SCREEN.right - 60 - 25, y: 100 };
      expect(snapPosition(pos, 60, 60, SCREEN)).toEqual({ x: SCREEN.right - 60 - 8, y: 100 });
    });

    it('snaps to the top edge within threshold', () => {
      const pos: Position = { x: 100, y: 25 };
      expect(snapPosition(pos, 60, 60, SCREEN)).toEqual({ x: 100, y: 8 });
    });

    it('snaps to the bottom edge within threshold', () => {
      const pos: Position = { x: 100, y: SCREEN.bottom - 60 - 25 };
      expect(snapPosition(pos, 60, 60, SCREEN)).toEqual({ x: 100, y: SCREEN.bottom - 60 - 8 });
    });

    it('does not snap when distance exceeds threshold', () => {
      const pos: Position = { x: 100, y: 100 };
      expect(snapPosition(pos, 60, 60, SCREEN)).toEqual(pos);
    });

    it('falls back to clamping when snapped position would leave the screen', () => {
      const pos: Position = { x: SCREEN.right - 10, y: SCREEN.bottom - 10 };
      const result = snapPosition(pos, 60, 60, SCREEN);
      expect(result.x).toBeLessThanOrEqual(SCREEN.right - 60 - 8);
      expect(result.y).toBeLessThanOrEqual(SCREEN.bottom - 60 - 8);
    });

    it('applies the same threshold and margin values used in production', () => {
      const pos: Position = { x: SCREEN.right - 60 - 29, y: 200 };
      expect(snapPosition(pos, 60, 60, SCREEN, 30, 8)).toEqual({
        x: SCREEN.right - 60 - 8,
        y: 200,
      });
    });
  });

  describe('detectDockEdge', () => {
    it('detects left, right, top, bottom and interior positions', () => {
      expect(detectDockEdge({ x: 8, y: 400 }, 78, 78, SCREEN)).toBe('left');
      expect(detectDockEdge({ x: 1920 - 78 - 8, y: 400 }, 78, 78, SCREEN)).toBe('right');
      expect(detectDockEdge({ x: 800, y: 10 }, 368, 72, SCREEN)).toBe('top');
      expect(detectDockEdge({ x: 800, y: 1080 - 72 - 8 }, 368, 72, SCREEN)).toBe('bottom');
      expect(detectDockEdge({ x: 600, y: 400 }, 78, 78, SCREEN)).toBeNull();
    });
  });

  describe('computeExpandedPosition', () => {
    it('expands up-and-left from bottom-right quadrant with bottom right origin', () => {
      const res = computeExpandedPosition({ x: 1820, y: 980 }, 78, 78, 348, 484, SCREEN, 8);
      expect(res.origin).toBe('bottom right');
      expect(res.pos.x).toBe(1820 + 78 - 348);
      expect(res.pos.y).toBe(980 + 78 - 484);
    });

    it('expands down-and-right from top-left quadrant with top left origin', () => {
      const res = computeExpandedPosition({ x: 16, y: 20 }, 78, 78, 348, 484, SCREEN, 8);
      expect(res.origin).toBe('top left');
      expect(res.pos).toEqual({ x: 16, y: 20 });
    });

    it('expands down-and-left from top-right and up-and-right from bottom-left', () => {
      const tr = computeExpandedPosition({ x: 1830, y: 24 }, 78, 78, 348, 484, SCREEN, 8);
      expect(tr.origin).toBe('top right');
      expect(tr.pos.x).toBe(1830 + 78 - 348);
      expect(tr.pos.y).toBe(24);

      const bl = computeExpandedPosition({ x: 24, y: 980 }, 78, 78, 348, 484, SCREEN, 8);
      expect(bl.origin).toBe('bottom left');
      expect(bl.pos.x).toBe(24);
      expect(bl.pos.y).toBe(980 + 78 - 484);
    });
  });

  describe('computePillPosition & drawer geometry', () => {
    it('morphs bubble to horizontal pill anchored to the same screen half', () => {
      const right = computePillPosition({ x: 1830, y: 500 }, 78, 78, 244, 72, SCREEN, 8);
      expect(right.dockSide).toBe('right');
      expect(right.pos.x).toBe(1830 + 78 - 244);
      expect(right.pos.y).toBe(503);

      const left = computePillPosition({ x: 12, y: 500 }, 78, 78, 244, 72, SCREEN, 8);
      expect(left.dockSide).toBe('left');
      expect(left.pos.x).toBe(12);
    });

    it('docks drawer handle flush to left or right edge and clamps vertical axis', () => {
      expect(computeDrawerHandlePosition(540, 44, 124, 'right', SCREEN)).toEqual({
        x: 1920 - 44,
        y: 540 - 62,
      });
      expect(computeDrawerHandlePosition(10, 44, 124, 'left', SCREEN)).toEqual({
        x: 0,
        y: 16,
      });
    });

    it('expands drawer flush to docked edge centered around handle', () => {
      const rightExp = computeDrawerExpandedPosition({ x: 1876, y: 478 }, 124, 334, 484, 'right', SCREEN);
      expect(rightExp.x).toBe(1920 - 334);
      expect(rightExp.y).toBe(540 - 242);

      const leftExp = computeDrawerExpandedPosition({ x: 0, y: 950 }, 124, 334, 484, 'left', SCREEN);
      expect(leftExp.x).toBe(0);
      expect(leftExp.y).toBe(1080 - 484 - 8);
    });
  });
});
