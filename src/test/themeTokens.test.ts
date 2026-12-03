/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blend, contrast, hex } from './contrast';

type Rgb = [number, number, number];
type ThemeName = 'light' | 'dark' | 'lumina' | 'warm' | 'glass';

const THEME_SELECTORS: Record<ThemeName, string> = {
  light: ':root',
  dark: '.dark',
  lumina: '.lumina',
  warm: '.warm',
  glass: '.glass',
};

const CANVAS_RGB: Record<ThemeName, Rgb> = {
  light: hex('#F7F8FA'),
  dark: hex('#131720'),
  lumina: hex('#F6F3ED'),
  warm: hex('#1B1815'),
  glass: hex('#152346'),
};

function parseThemeTokens(theme: ThemeName): Record<string, string> {
  const css = readFileSync('src/index.css', 'utf8');
  const selector = THEME_SELECTORS[theme];
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^\\s*${escaped}\\s*\\{([\\s\\S]*?)\\n  \\}`, 'm').exec(css);
  if (!match) throw new Error(`missing theme block for ${selector}`);
  const tokens: Record<string, string> = {};
  for (const [, name, value] of match[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[name.trim()] = value.trim();
  }
  const colorScheme = /color-scheme\s*:\s*([^;]+);/.exec(match[1])?.[1];
  if (colorScheme) tokens['color-scheme'] = colorScheme.trim();
  return tokens;
}

function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return { rgb: hex(trimmed), alpha: 1 };
  }
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(trimmed);
  if (!m) throw new Error(`unsupported color format: "${value}"`);
  return {
    rgb: [Number(m[1]), Number(m[2]), Number(m[3])],
    alpha: m[4] === undefined ? 1 : Number(m[4]),
  };
}

function paintOver(colorValue: string, under: Rgb): Rgb {
  const { rgb, alpha } = parseColor(colorValue);
  return alpha >= 1 ? rgb : blend(rgb, alpha, under);
}

describe('theme tokens contrast and material invariants across all 5 themes', () => {
  const allThemes: ThemeName[] = ['light', 'lumina', 'dark', 'warm', 'glass'];

  it.each(allThemes)('%s declares matching color-scheme and opaque floating surfaces', (theme) => {
    const tokens = parseThemeTokens(theme);
    const expectedScheme = theme === 'light' || theme === 'lumina' ? 'light' : 'dark';
    expect(tokens['color-scheme']).toBe(expectedScheme);
    expect(parseColor(tokens['--surface-popover']).alpha).toBe(1);
    expect(parseColor(tokens['--surface-overlay-solid']).alpha).toBe(1);
  });

  it.each(allThemes)('%s achieves WCAG AA >= 4.5:1 on danger chip, danger CTA, and priority P1-P4', (theme) => {
    const tokens = parseThemeTokens(theme);
    const canvas = CANVAS_RGB[theme];
    const card = paintOver(tokens['--task-card-bg'], canvas);
    const elevated = paintOver(tokens['--surface-elevated'], canvas);

    // 1. Danger chip text on danger-soft
    const dangerChipBg = paintOver(tokens['--signal-danger-soft'], card);
    const dangerFg = paintOver(tokens['--signal-danger'], dangerChipBg);
    expect(contrast(dangerFg, dangerChipBg)).toBeGreaterThanOrEqual(4.5);

    // 2. Solid danger button (delete confirm / close hover)
    const actionDangerBg = paintOver(tokens['--action-danger'], card);
    const actionDangerFg = paintOver(tokens['--action-danger-ink'], actionDangerBg);
    expect(contrast(actionDangerFg, actionDangerBg)).toBeGreaterThanOrEqual(4.5);

    // 3. Priority P1-P4 on both card and elevated surfaces
    for (const level of [1, 2, 3, 4]) {
      const color = tokens[`--priority-${level}`];
      expect(contrast(paintOver(color, card), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(paintOver(color, elevated), elevated)).toBeGreaterThanOrEqual(4.5);
    }

    // 4. Unchecked toggle thumb clearly separates from track (prevents Glass invisible knob)
    const track = paintOver(tokens['--line-strong'], elevated);
    const thumb = paintOver(tokens['--toggle-thumb'], track);
    expect(contrast(thumb, track)).toBeGreaterThanOrEqual(1.5);
  });

  it('keeps clean unstained paper for light themes and luminous wash for dark themes', () => {
    for (const lightTheme of ['light', 'lumina'] as ThemeName[]) {
      const tokens = parseThemeTokens(lightTheme);
      expect(tokens['--overdue-wash']).toBe('none');
      expect(tokens['--overdue-border']).toBe('var(--line-hairline)');
      expect(tokens['--overdue-check-bg']).toBe('transparent');
    }

    for (const darkTheme of ['dark', 'warm', 'glass'] as ThemeName[]) {
      const tokens = parseThemeTokens(darkTheme);
      expect(tokens['--overdue-wash']).toContain('linear-gradient');
      expect(tokens['--overdue-check-bg']).toBe('var(--signal-danger-soft)');
    }
  });
});
