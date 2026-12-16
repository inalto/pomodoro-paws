// The accent colours of the app: one for the focus (primary buttons, the dial, the ring, marks and
// links) and one for each break, which is how a break is told from a focus at a glance. The user
// may pick any of the three in Personalizza.
//
// A picked colour is never used as it is. It gives the hue; each token is then moved to a fixed
// luminance, so every pair that carries text keeps AA whatever was picked (black, white and pure
// yellow included). src/__tests__/accent.test.ts computes the pairs, also on a see-through surface
// at its 92 % floor.
//
// The tokens are written in a <style> element, not on <html>'s style attribute: the browser
// Picture-in-Picture mini window mirrors the style sheets of the page (src/mini.ts), so it follows.
import { watchEffect } from 'vue';
import { mix, parseHex, toHex, toLuminance, type Rgb } from '@/backgrounds';
import { isDark } from '@/composables/useTheme';
import { DEFAULT_ACCENT, DEFAULT_ACCENTS, accentPref } from '@/prefs';
import { app } from '@/stores/app';
import type { AppearancePrefs, Phase } from '@/types';

export { DEFAULT_ACCENT, DEFAULT_ACCENTS, accentPref };

/** Where each phase keeps its pick, and the prefix of its tokens in tokens.css. */
export const ACCENT_SLOTS = [
  { phase: 'focus', key: 'accent', token: 'focus' },
  { phase: 'short_break', key: 'accentShort', token: 'short' },
  { phase: 'long_break', key: 'accentLong', token: 'long' },
] as const satisfies readonly { phase: Phase; key: keyof AppearancePrefs; token: string }[];

export type AccentKey = (typeof ACCENT_SLOTS)[number]['key'];

const SUGGESTED = ['#c42b28', '#d9682a', '#a87a12', '#2f7d4a', '#0b6870', '#36578f', '#6a4fc4', '#b0368f'];

/** Suggested accents for a phase; the first is its built-in one. */
export function accentPresets(phase: Phase): string[] {
  const builtIn = DEFAULT_ACCENTS[phase];
  return [builtIn, ...SUGGESTED.filter((color) => color !== builtIn)];
}

const WHITE: Rgb = [255, 255, 255];
const NIGHT: Rgb = [38, 46, 60];

/** Luminance of each token. Light: text on the cream surface (and white on the fill) needs the
 *  accent at 0.136 or darker; 0.125 leaves a margin. Dark: the accent is light text on night blue,
 *  the fill is a mid colour with white on it. */
const LIGHT = { accent: 0.125, soft: 0.8 };
const DARK = { accent: 0.42, soft: 0.031, fill: 0.16 };

export interface AccentTokens {
  accent: string;
  soft: string;
  fill: string;
  onFill: string;
}

/** The four colours of a phase for a picked colour and a theme. */
export function accentTokens(color: string, dark: boolean): AccentTokens {
  const rgb = parseHex(color);
  if (dark) {
    return {
      accent: toHex(toLuminance(rgb, DARK.accent)),
      soft: toHex(toLuminance(mix(rgb, NIGHT, 0.75), DARK.soft)),
      fill: toHex(toLuminance(rgb, DARK.fill)),
      onFill: '#ffffff',
    };
  }
  const accent = toHex(toLuminance(rgb, LIGHT.accent));
  return { accent, soft: toHex(toLuminance(mix(rgb, WHITE, 0.8), LIGHT.soft)), fill: accent, onFill: '#ffffff' };
}

const STYLE_ID = 'pk-accent';

/** The style sheet text for the stored accents; empty when all three are the built-in ones. */
export function accentCss(appearance: Partial<Record<AccentKey, unknown>> | null | undefined, dark: boolean): string {
  const lines: string[] = [];
  for (const slot of ACCENT_SLOTS) {
    const picked = accentPref(appearance?.[slot.key], DEFAULT_ACCENTS[slot.phase]);
    if (picked === null) continue;
    const t = accentTokens(picked, dark);
    lines.push(
      `--${slot.token}-accent: ${t.accent};`,
      `--${slot.token}-soft: ${t.soft};`,
      `--${slot.token}-fill: ${t.fill};`,
      `--on-${slot.token}-fill: ${t.onFill};`,
    );
  }
  // Same weight as the dark rule of tokens.css and later in the document, so it wins in both themes.
  return lines.length === 0 ? '' : `html:root[data-theme] { ${lines.join(' ')} }`;
}

/** Keep the page in step with the stored accents. Call once per window (main and mini). */
export function useAccent(): void {
  watchEffect(() => {
    const css = accentCss(app.prefs.appearance, isDark.value);
    let style = document.getElementById(STYLE_ID);
    if (css === '') {
      style?.remove();
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
  }, { flush: 'sync' });
}
