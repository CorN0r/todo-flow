import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BUBBLE_COLORS,
  DEFAULT_BUBBLE_SIZE,
  MAX_BUBBLE_SIZE,
  MIN_BUBBLE_SIZE,
  VALID_WIDGET_THEMES,
  clampBubbleSize,
  getBubbleFontSize,
  getBubbleWindowSize,
  getGradientWidgetVisual,
  getThemeWidgetVisual,
  parseBadgeSource,
  parseBubbleColors,
  parseBubbleSize,
  parseDrawerHandleStyle,
  parseDrawerSide,
  parseWidgetForm,
  resolveBubbleMode,
  resolveWidgetTheme,
} from '../../lib/bubble';

describe('bubble & widget appearance helpers', () => {
  it('clamps bubble size within valid bounds and falls back on invalid values', () => {
    expect(clampBubbleSize(10)).toBe(MIN_BUBBLE_SIZE);
    expect(clampBubbleSize(99)).toBe(MAX_BUBBLE_SIZE);
    expect(clampBubbleSize(39.6)).toBe(40);
    expect(clampBubbleSize(Number.NaN)).toBe(DEFAULT_BUBBLE_SIZE);
  });

  it('parses stored bubble size strings safely', () => {
    expect(parseBubbleSize(null)).toBe(DEFAULT_BUBBLE_SIZE);
    expect(parseBubbleSize('')).toBe(DEFAULT_BUBBLE_SIZE);
    expect(parseBubbleSize('bad')).toBe(DEFAULT_BUBBLE_SIZE);
    expect(parseBubbleSize('32')).toBe(32);
    expect(parseBubbleSize('16')).toBe(MIN_BUBBLE_SIZE);
    expect(parseBubbleSize('120')).toBe(MAX_BUBBLE_SIZE);
  });

  it('computes transparent window size with shadow and hover headroom', () => {
    expect(getBubbleWindowSize(48)).toBe(88);
    expect(getBubbleWindowSize(32)).toBe(72);
    expect(getBubbleWindowSize(28)).toBe(68);
    expect(getBubbleWindowSize(64)).toBe(106);
    // Always leaves at least 36px total headroom (>=18px per side) for zero-clip contact shadow + hover scale
    for (let s = MIN_BUBBLE_SIZE; s <= MAX_BUBBLE_SIZE; s += 2) {
      expect(getBubbleWindowSize(s)).toBeGreaterThanOrEqual(Math.ceil(s * 1.08 + 36));
    }
  });

  it('scales font size with bubble diameter and digit count', () => {
    expect(getBubbleFontSize(48, 1)).toBe(16);
    expect(getBubbleFontSize(32, 1)).toBe(11);
    expect(getBubbleFontSize(28, 1)).toBe(10);
    expect(getBubbleFontSize(32, 3)).toBeLessThan(getBubbleFontSize(32, 1));
  });

  it('parses bubble color JSON with fallback', () => {
    expect(parseBubbleColors(null)).toEqual(DEFAULT_BUBBLE_COLORS);
    expect(parseBubbleColors('invalid-json')).toEqual(DEFAULT_BUBBLE_COLORS);
    expect(parseBubbleColors('{"from":"#111","via":"#222","to":"#333"}')).toEqual({
      from: '#111',
      via: '#222',
      to: '#333',
    });
  });

  it('resolves bubble mode with graceful migration for existing custom colors', () => {
    expect(resolveBubbleMode(null, null)).toBe('theme');
    expect(resolveBubbleMode(null, '')).toBe('theme');
    expect(resolveBubbleMode(null, '{"from":"#111","via":"#222","to":"#333"}')).toBe('gradient');
    expect(resolveBubbleMode('theme', '{"from":"#111","via":"#222","to":"#333"}')).toBe('theme');
    expect(resolveBubbleMode('gradient', null)).toBe('gradient');
  });

  it('parses widget form, drawer handle, side, and badge source safely', () => {
    expect(parseWidgetForm(null)).toBe('bubble');
    expect(parseWidgetForm('drawer')).toBe('drawer');
    expect(parseWidgetForm('ticker')).toBe('ticker');
    expect(parseWidgetForm('unknown')).toBe('bubble');

    expect(parseDrawerHandleStyle(null)).toBe('ear');
    expect(parseDrawerHandleStyle('ribbon')).toBe('ribbon');
    expect(parseDrawerHandleStyle('invalid')).toBe('ear');

    expect(parseDrawerSide(null)).toBe('right');
    expect(parseDrawerSide('left')).toBe('left');
    expect(parseDrawerSide('top')).toBe('right');

    expect(parseBadgeSource(null)).toBe('myday');
    expect(parseBadgeSource('overdue')).toBe('overdue');
    expect(parseBadgeSource('today')).toBe('today');
    expect(parseBadgeSource('all')).toBe('all');
    expect(parseBadgeSource('bad')).toBe('myday');
  });

  it('returns distinct precision watchface tokens for all 6 themes and gradients', () => {
    for (const theme of VALID_WIDGET_THEMES) {
      const resolved = resolveWidgetTheme(theme);
      const visual = getThemeWidgetVisual(theme, resolved);
      expect(visual.background).toBeTruthy();
      expect(visual.border).toBeTruthy();
      expect(visual.boxShadow).toBeTruthy();
      expect(visual.textColor).toBeTruthy();
      expect(visual.ribbonFill).toBeTruthy();
    }
    expect(getThemeWidgetVisual('glass', 'dark').backdropFilter).toContain('blur(');
    const grad = getGradientWidgetVisual(DEFAULT_BUBBLE_COLORS);
    expect(grad.background).toContain(DEFAULT_BUBBLE_COLORS.from);
    expect(grad.boxShadow).toContain('inset');
  });
});
