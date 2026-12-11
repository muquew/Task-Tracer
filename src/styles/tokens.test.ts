import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const tokensCss = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

/**
 * Project colors double as text-grade colors (dots, rings, check
 * fills, and any project-name tinting), so every --proj-* value must
 * clear WCAG AA 4.5:1 against the worst surface of its theme:
 * light #f2eee5 (darkest --bg stop; --card/--paper are lighter) and
 * dark #2e2d29 (--glass2 solid; --card/--paper are darker).
 * Audit P3: the original single palette failed 5/8 in light and
 * 8/8 in dark, and dark had no overrides at all.
 */

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** --proj-* values declared in one theme block (light = :root). */
function projectPalette(theme: 'light' | 'dark'): string[] {
  const darkStart = tokensCss.indexOf(":root[data-theme='dark']");
  expect(darkStart).toBeGreaterThan(0);
  const block =
    theme === 'light' ? tokensCss.slice(0, darkStart) : tokensCss.slice(darkStart);
  const values = [...block.matchAll(/--proj-(\d):\s*(#[0-9a-f]{6});/gi)]
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((m) => m[2] as string);
  expect(values).toHaveLength(8);
  return values;
}

describe('project palette contrast (audit P3)', () => {
  it('light palette clears 4.5:1 on the darkest light surface', () => {
    for (const color of projectPalette('light')) {
      expect(contrast(color, '#f2eee5'), color).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, '#fffdf9'), color).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('dark palette clears 4.5:1 on the lightest dark surface', () => {
    for (const color of projectPalette('dark')) {
      expect(contrast(color, '#2e2d29'), color).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, '#24221f'), color).toBeGreaterThanOrEqual(4.5);
    }
  });
});
