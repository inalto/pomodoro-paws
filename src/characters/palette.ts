// PKC palette: color slots, derived shades and the CSS custom properties the engine sets.
// See docs/character-format.md, "Colori".

/** Shades the engine derives from every color slot: `<slot>-dark`, `<slot>-light` and `<slot>-ink`. */
export const DERIVED_SUFFIXES = ['dark', 'light', 'ink'] as const;
export type DerivedSuffix = (typeof DERIVED_SUFFIXES)[number];

/** Slot and variant names: lower-case words separated by single dashes. */
export const NAME_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const HEX6_RE = /^#[0-9a-f]{6}$/i;
const HEX3_RE = /^#[0-9a-f]{3}$/i;

/** Strict `#rrggbb` check (the only form a manifest may use). */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX6_RE.test(value);
}

/** Lower-case `#rrggbb` from `#rgb` / `#rrggbb` (any case, surrounding spaces); `null` if not a hex color. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (HEX6_RE.test(v)) return v;
  if (HEX3_RE.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return null;
}

export interface Hsl {
  /** 0..360 */
  h: number;
  /** 0..1 */
  s: number;
  /** 0..1 */
  l: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function hexToHsl(hex: string): Hsl {
  const v = normalizeHex(hex) ?? '#000000';
  const r = parseInt(v.slice(1, 3), 16) / 255;
  const g = parseInt(v.slice(3, 5), 16) / 255;
  const b = parseInt(v.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: clamp01(s), l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const sat = clamp01(s);
  const lig = clamp01(l);
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = lig - c / 2;
  const to = (n: number) =>
    Math.round(clamp01(n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** WCAG relative luminance of a hex color, 0..1. */
export function luminance(hex: string): number {
  const v = normalizeHex(hex) ?? '#000000';
  const channel = (i: number) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two hex colors, 1..21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Below this lightness a darker shade would be invisible, so `-dark` goes lighter instead. */
const DARK_FLIP_BELOW = 0.3;

/**
 * The derived shade of a base color.
 * - `dark`: 20 lightness points darker and a little less saturated (outlines, stripes, shadows).
 *   For very dark colors (lightness < 30%) it is 22 points *lighter*, so a line drawn with it
 *   stays visible on a black coat.
 * - `light`: half way to white (highlights, tips).
 * - `ink`: a line color for details drawn on top of the slot color (brows, mouth, eye outlines):
 *   a very dark tone of the same hue, or a very light one when that contrasts better.
 */
export function shade(hex: string, suffix: DerivedSuffix): string {
  const { h, s, l } = hexToHsl(hex);
  if (suffix === 'light') return hslToHex({ h, s: s * 0.9, l: l + (1 - l) * 0.5 });
  if (suffix === 'ink') {
    const darkInk = hslToHex({ h, s: Math.min(s, 0.3), l: 0.18 });
    const lightInk = hslToHex({ h, s: Math.min(s, 0.3), l: 0.94 });
    return contrast(hex, darkInk) >= contrast(hex, lightInk) ? darkInk : lightInk;
  }
  if (l < DARK_FLIP_BELOW) return hslToHex({ h, s: s * 0.8, l: l + 0.22 });
  return hslToHex({ h, s: s * 0.82, l: l - 0.2 });
}

/** `fur-dark` → `fur`; `fur` → `fur`. */
export function baseSlot(ref: string): string {
  for (const suffix of DERIVED_SUFFIXES) {
    if (ref.endsWith(`-${suffix}`)) return ref.slice(0, -suffix.length - 1);
  }
  return ref;
}

/** True when the name ends with a reserved shade suffix (not allowed for a manifest slot). */
export function isDerivedName(name: string): boolean {
  return baseSlot(name) !== name;
}

/** CSS custom property that carries a slot reference: `fur-dark` → `--pk-fur-dark`. */
export function slotVar(ref: string): string {
  return `--pk-${ref}`;
}

/** Every custom property for a set of slot colors: the base color and its derived shades. */
export function paletteVars(colors: Record<string, string>): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [slot, value] of Object.entries(colors)) {
    const hex = normalizeHex(value);
    if (!hex) continue;
    vars[slotVar(slot)] = hex;
    for (const suffix of DERIVED_SUFFIXES) vars[slotVar(`${slot}-${suffix}`)] = shade(hex, suffix);
  }
  return vars;
}
