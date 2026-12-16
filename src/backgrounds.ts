// Page backgrounds: pure CSS (gradients and patterns), no image files.
//
// Every background is drawn from a few tones derived from one tint. The tones are normalised to
// fixed luminances, so whatever tint the user picks (black and pure blue included) the page text
// keeps an AA contrast on top of the pattern, in the light and in the dark theme.
import { timer } from '@/i18n/it/timer';

export interface BackgroundDef {
  id: string;
  label: string;
  /** Default tint (#rrggbb) the user may override. */
  color: string;
  /** Returns CSS declarations for the full-page layer given a tint and the theme. */
  css(tint: string, dark: boolean): Record<string, string>;
  /** The same drawing made to fit a small thumbnail, for backgrounds whose subject would fall
   *  outside one (the shelf sits at the bottom of a large tile). Without it, `css` is the preview. */
  preview?(tint: string, dark: boolean): Record<string, string>;
}

export type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** The page colours of tokens.css: tints are pulled towards them so backgrounds stay in family. */
const CREAM: Rgb = [251, 243, 230];
const COCOA: Rgb = [28, 34, 45];
const SUN: Rgb = [240, 163, 107];
const FALLBACK_TINT = '#f3e6d3';

export function parseHex(hex: unknown): Rgb {
  // Stored tints come from user data (an import file included): anything that is not a colour
  // falls back to the default tint instead of breaking the page.
  if (typeof hex !== 'string') return parseHex(FALLBACK_TINT);
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex.trim());
  if (short) return [1, 2, 3].map((i) => parseInt(short[i] + short[i], 16)) as Rgb;
  const long = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (long) return [1, 2, 3].map((i) => parseInt(long[i], 16)) as Rgb;
  return parseHex(FALLBACK_TINT);
}

export function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;
}

function alpha(rgb: Rgb, a: number): string {
  return `rgba(${rgb.map((c) => Math.round(c)).join(', ')}, ${a})`;
}

/** WCAG relative luminance, 0 (black) … 1 (white). */
export function luminance(color: string | Rgb): number {
  const rgb = typeof color === 'string' ? parseHex(color) : color;
  const [r, g, b] = rgb.map((c) => {
    const v = Math.min(255, Math.max(0, c)) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (1 … 21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Move a colour towards white or black until it has exactly the wanted luminance. */
export function toLuminance(rgb: Rgb, target: number): Rgb {
  const towards = luminance(rgb) < target ? WHITE : BLACK;
  const rising = towards === WHITE;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i += 1) {
    const middle = (low + high) / 2;
    const reached = luminance(mix(rgb, towards, middle)) >= target;
    if (reached === rising) high = middle;
    else low = middle;
  }
  return mix(rgb, towards, rising ? high : low);
}

export interface Tones {
  /** The flat page colour. */
  base: string;
  /** A gentle second colour for large shapes. */
  soft: string;
  /** The strongest pattern colour. Text stays AA on it. */
  deep: string;
  /** Small highlights (stars, drops): lighter than everything else. Never used for large areas
   *  in the dark theme. */
  spark: string;
  /** A warm glow for the dawn. */
  glow: string;
}

/** Luminance of each tone. Light: text-muted (#545c6b) needs ≥ 0.66 behind it for 4.5:1.
 *  Dark: text-muted (#c9beb0) needs ≤ 0.076. */
const LIGHT = { base: 0.86, soft: 0.78, deep: 0.69, spark: 0.95, glow: 0.76 };
const DARK = { base: 0.016, soft: 0.032, deep: 0.058, spark: 0.4, glow: 0.045 };

/** The tones a background is painted with, for a tint and a theme. */
export function tones(tint: string, dark: boolean): Tones {
  const rgb = parseHex(tint);
  const family = dark ? mix(rgb, COCOA, 0.5) : mix(rgb, CREAM, 0.3);
  const levels = dark ? DARK : LIGHT;
  const tone = (from: Rgb, level: number) => toLuminance(from, level);
  return {
    base: toHex(tone(family, levels.base)),
    soft: toHex(tone(family, levels.soft)),
    deep: toHex(tone(family, levels.deep)),
    spark: toHex(tone(dark ? mix(rgb, CREAM, 0.6) : family, levels.spark)),
    glow: toHex(tone(mix(family, SUN, 0.55), levels.glow)),
  };
}

function layers(color: string, list: { image: string; size?: string; position?: string; repeat?: string }[]) {
  return {
    'background-color': color,
    'background-image': list.map((l) => l.image).join(', ') || 'none',
    'background-size': list.map((l) => l.size ?? 'auto').join(', ') || 'auto',
    'background-position': list.map((l) => l.position ?? '0 0').join(', ') || '0 0',
    'background-repeat': list.map((l) => l.repeat ?? 'repeat').join(', ') || 'repeat',
  };
}

/** A filled circle or ellipse with a soft edge at a point of its tile. */
function blob(color: string, shape: string, at: string): string {
  return `radial-gradient(${shape} at ${at}, ${color} 96%, transparent)`;
}

/** The shelf with its two pots, drawn at scale `k` on a tile anchored at `position`. */
function shelf(tint: string, dark: boolean, k: number, position?: string): Record<string, string> {
  const c = tones(tint, dark);
  const px = (n: number) => `${Number((n * k).toFixed(2))}px`;
  const tile = `${px(280)} ${px(240)}`;
  const on = (image: string) => ({ image, size: tile, position });
  const circle = (r: number) => `circle ${px(r)}`;
  const ellipse = (rx: number, ry: number) => `ellipse ${px(rx)} ${px(ry)}`;
  const at = (x: number, y: number) => `${px(x)} ${px(y)}`;
  return layers(c.base, [
    // The board, in front of the pots.
    on(`linear-gradient(180deg, transparent calc(100% - ${px(10)}), ${c.deep} calc(100% - ${px(10)}))`),
    // Two round pots standing on it.
    on(blob(c.deep, ellipse(22, 17), at(62, 216))),
    on(blob(c.deep, ellipse(18, 15), at(196, 218))),
    // A leafy bush …
    on(blob(c.soft, circle(19), at(62, 184))),
    on(blob(c.soft, circle(13), at(45, 194))),
    on(blob(c.soft, circle(14), at(80, 193))),
    // … and a cactus with two arms.
    on(blob(c.soft, ellipse(12, 32), at(196, 176))),
    on(blob(c.soft, ellipse(6, 12), at(178, 184))),
    on(blob(c.soft, ellipse(6, 11), at(214, 172))),
  ]);
}

const L = timer.backgrounds;

export const BACKGROUNDS: BackgroundDef[] = [
  {
    id: 'paper',
    label: L.paper,
    color: '#f3e6d3',
    css(tint, dark) {
      const c = tones(tint, dark);
      const grain = alpha(parseHex(c.deep), dark ? 0.7 : 0.55);
      return layers(c.base, [
        { image: `radial-gradient(circle at 1px 1px, ${grain} 1px, transparent 1.6px)`, size: '22px 22px' },
        { image: `radial-gradient(circle at 1px 1px, ${grain} 1px, transparent 1.6px)`, size: '34px 34px', position: '11px 17px' },
        { image: `repeating-linear-gradient(98deg, transparent 0 9px, ${alpha(parseHex(c.soft), 0.35)} 9px 10px)` },
      ]);
    },
  },
  {
    id: 'dots',
    label: L.dots,
    color: '#f6c1a8',
    css(tint, dark) {
      const c = tones(tint, dark);
      const dot = `radial-gradient(circle, ${c.soft} 6px, transparent 6.6px)`;
      return layers(c.base, [
        { image: dot, size: '48px 48px' },
        { image: dot, size: '48px 48px', position: '24px 24px' },
      ]);
    },
  },
  {
    id: 'picnic',
    label: L.picnic,
    color: '#f0a36b',
    css(tint, dark) {
      const c = tones(tint, dark);
      const band = alpha(parseHex(c.deep), 0.5);
      return layers(c.base, [
        { image: `linear-gradient(90deg, ${band} 50%, transparent 50%)`, size: '56px 56px' },
        { image: `linear-gradient(${band} 50%, transparent 50%)`, size: '56px 56px' },
      ]);
    },
  },
  {
    id: 'dawn',
    label: L.dawn,
    color: '#f6c1a8',
    css(tint, dark) {
      const c = tones(tint, dark);
      return layers(c.base, [
        {
          image: `radial-gradient(ellipse 90% 50% at 50% 100%, ${c.glow} 0%, transparent 72%)`,
          size: '100% 100%',
          repeat: 'no-repeat',
        },
        {
          image: `linear-gradient(180deg, ${c.soft} 0%, ${c.base} 55%, ${c.glow} 100%)`,
          size: '100% 100%',
          repeat: 'no-repeat',
        },
      ]);
    },
  },
  {
    id: 'rain',
    label: L.rain,
    color: '#9db4c8',
    css(tint, dark) {
      const c = tones(tint, dark);
      const bar = (angle: string, at: string) =>
        `linear-gradient(${angle}, transparent calc(${at} - 7px), ${c.deep} calc(${at} - 7px), ${c.deep} calc(${at} + 7px), transparent calc(${at} + 7px))`;
      const drop = dark ? c.spark : c.deep;
      return layers(c.base, [
        // The window: one upright and one cross bar.
        { image: bar('90deg', '50%'), size: '100% 100%', repeat: 'no-repeat' },
        { image: bar('180deg', '40%'), size: '100% 100%', repeat: 'no-repeat' },
        // Rain on the glass: three grids of thin drops with different pitches.
        { image: blob(alpha(parseHex(drop), dark ? 0.35 : 0.9), 'ellipse 1.5px 9px', '12px 20px'), size: '46px 78px' },
        { image: blob(alpha(parseHex(drop), dark ? 0.28 : 0.7), 'ellipse 1.5px 7px', '30px 50px'), size: '62px 96px', position: '20px 10px' },
        { image: blob(alpha(parseHex(drop), dark ? 0.22 : 0.55), 'ellipse 1px 5px', '50px 30px'), size: '84px 118px', position: '7px 44px' },
        { image: `linear-gradient(180deg, ${c.soft}, ${c.base})`, size: '100% 100%', repeat: 'no-repeat' },
      ]);
    },
  },
  {
    id: 'shelf',
    label: L.shelf,
    color: '#a8bfa0',
    css(tint, dark) {
      return shelf(tint, dark, 1);
    },
    // The board is 240 px down the tile and a thumbnail is 56 px tall: drawn as it is, the
    // thumbnail shows an empty wall. A smaller tile hung from the bottom edge shows the shelf.
    preview(tint, dark) {
      return shelf(tint, dark, 0.3, '0 100%');
    },
  },
  {
    id: 'night',
    label: L.night,
    color: '#8f86c9',
    css(tint, dark) {
      const c = tones(tint, dark);
      const star = (size: string, at: string) => blob(c.spark, `circle ${size}`, at);
      // In the light theme the sky is the deepest tone text can sit on, so the stars still show.
      const sky = dark ? c.base : c.deep;
      const moon = dark ? c.deep : c.spark;
      return layers(sky, [
        // A crescent: a disc with a bite in the sky colour.
        { image: blob(sky, 'circle 24px', 'calc(84% + 13px) calc(13% - 7px)'), size: '100% 100%', repeat: 'no-repeat' },
        { image: blob(moon, 'circle 28px', '84% 13%'), size: '100% 100%', repeat: 'no-repeat' },
        // Stars: three grids with pitches that do not line up.
        { image: star('1.3px', '20px 30px'), size: '120px 120px' },
        { image: star('1px', '70px 90px'), size: '170px 150px' },
        { image: star('1.7px', '40px 110px'), size: '230px 210px' },
        { image: `linear-gradient(180deg, transparent 45%, ${c.soft} 100%)`, size: '100% 100%', repeat: 'no-repeat' },
      ]);
    },
  },
  {
    id: 'plain',
    label: L.plain,
    color: '#fbf3e6',
    css(tint, dark) {
      return layers(tones(tint, dark).base, []);
    },
  },
];

/** The background for an id; unknown ids fall back to the first one (paper). */
export function getBackground(id: string): BackgroundDef {
  return BACKGROUNDS.find((b) => b.id === id) ?? BACKGROUNDS[0];
}
