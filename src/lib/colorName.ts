// A plain Italian name for a colour, for the people who cannot see the swatch: a screen reader
// says "Pelo: arancione" instead of spelling out "#f0a36b". The name is approximate by design
// (a family and, where it helps, "chiaro" or "scuro"); the words live in src/i18n.
import { t } from '@/i18n';

const N = t.customize.colors.names;
const light = t.customize.colors.light;
const dark = t.customize.colors.dark;

interface Hsl {
  /** 0 … 360 */
  h: number;
  /** 0 … 1 */
  s: number;
  /** 0 … 1 */
  l: number;
  /** max − min of the channels, 0 … 1: how far the colour is from a grey. */
  chroma: number;
}

function toHsl(hex: string): Hsl | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return null;
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(match[i], 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const l = (max + min) / 2;
  if (chroma === 0) return { h: 0, s: 0, l, chroma };
  const s = chroma / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / chroma) % 6;
  else if (max === g) h = (b - r) / chroma + 2;
  else h = (r - g) / chroma + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l, chroma };
}

/** A family name with "scuro" or "chiaro" at the ends of the lightness scale. */
function shaded(name: string, l: number, lightFrom = 0.72, darkBelow = 0.32): string {
  if (l < darkBelow) return dark(name);
  if (l >= lightFrom) return light(name);
  return name;
}

/** Oranges, browns and the pale warm colours share one stretch of the wheel. */
function warm(s: number, l: number): string {
  if (l >= 0.9) return N.cream;
  if (s < 0.45) {
    if (l >= 0.7) return shaded(N.beige, l, 0.84, 0);
    return shaded(N.brown, l, 0.5, 0.28);
  }
  if (l < 0.42) return shaded(N.brown, l, 1, 0.28);
  return shaded(N.orange, l, 0.74, 0);
}

/**
 * The name of a colour written as #rrggbb. Anything else is returned unchanged.
 */
export function colorName(hex: string): string {
  const c = toHsl(hex);
  if (c === null) return hex;
  const { h, s, l, chroma } = c;

  if (l <= 0.07) return N.black;
  if (l >= 0.985) return N.white;
  // Greys: almost no difference between the channels.
  if (chroma < 0.04 || s < 0.1) {
    if (l >= 0.93) return N.white;
    return shaded(N.grey, l, 0.7, 0.33);
  }

  if (h < 15 || h >= 345) return l >= 0.72 ? shaded(N.pink, l, 0.86) : shaded(N.red, l, 1);
  if (h < 40) return warm(s, l);
  if (h < 65) return l >= 0.9 && s < 0.9 ? N.cream : shaded(N.yellow, l, 0.8, 0.3);
  if (h < 95) return shaded(N.lime, l, 0.8);
  if (h < 150) return shaded(N.green, l);
  if (h < 180) return shaded(N.aqua, l, 0.78);
  if (h < 200) return shaded(N.turquoise, l, 0.78);
  if (h < 225) return shaded(N.sky, l, 0.8);
  if (h < 255) return shaded(N.blue, l);
  if (h < 290) return l >= 0.72 ? N.lilac : shaded(N.violet, l, 1);
  if (h < 325) return l >= 0.78 ? shaded(N.pink, l, 0.9) : shaded(N.fuchsia, l, 1);
  return shaded(N.pink, l, 0.86, 0.45);
}

/**
 * Names for a row of swatches, in order, every one different: where two colours share a name
 * the later ones get a number ("crema", "crema 2").
 */
export function colorNames(hexes: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return hexes.map((hex) => {
    const name = colorName(hex);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : t.customize.colors.nth(name, count);
  });
}
