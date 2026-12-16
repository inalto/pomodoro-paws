import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { ACCENT_SLOTS, DEFAULT_ACCENT, DEFAULT_ACCENTS, accentCss, accentPref, accentPresets, accentTokens, useAccent } from '@/accent';
import { contrast, parseHex, toHex, type Rgb } from '@/backgrounds';
import { defaultPrefs, normalizePrefs } from '@/prefs';
import { app as store } from '@/stores/app';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  return { app: reactive({ prefs: defaultPrefs(), timer: { phase: 'focus', status: 'idle' } }) };
});

/** The mocked store is writable (the real one is read-only outside its own actions). */
const app = store as unknown as { prefs: ReturnType<typeof defaultPrefs> };
import { SURFACE_FLOOR } from '@/translucency';

// The surfaces of tokens.css the accent is read on.
const LIGHT = { surface: '#fffaf2', surface2: '#f6ecdc', onAccent: '#ffffff' };
const DARK = { surface: '#262e3c', surface2: '#2f3848', onAccent: '#1a1f29' };

/** A surface at the see-through floor over a black or a white desktop. */
function floored(surface: string, desktop: Rgb): string {
  const a = SURFACE_FLOOR / 100;
  return toHex(parseHex(surface).map((c, i) => c * a + desktop[i] * (1 - a)) as Rgb);
}

const PICKS = [
  ...accentPresets('focus'),
  '#000000', '#ffffff', '#808080', '#ffff00', '#0000ff', '#00ff00', '#ff00ff', '#ff0000', '#00ffff', '#3a1f00',
];

describe('accentTokens', () => {
  for (const pick of PICKS) {
    it(`keeps AA in the light theme for ${pick}`, () => {
      const t = accentTokens(pick, false);
      expect(contrast(t.accent, LIGHT.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, LIGHT.surface2)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, floored(LIGHT.surface, [0, 0, 0]))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, t.soft)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.onFill, t.fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(LIGHT.onAccent, t.accent)).toBeGreaterThanOrEqual(4.5);
    });

    it(`keeps AA in the dark theme for ${pick}`, () => {
      const t = accentTokens(pick, true);
      expect(contrast(t.accent, DARK.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, DARK.surface2)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, floored(DARK.surface, [255, 255, 255]))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, t.soft)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.onFill, t.fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(DARK.onAccent, t.accent)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('keeps the hue of the pick: two different picks give different accents', () => {
    expect(accentTokens('#2f5fb3', false).accent).not.toBe(accentTokens('#2f7d4a', false).accent);
    const blue = parseHex(accentTokens('#2f5fb3', false).accent);
    expect(blue[2]).toBeGreaterThan(blue[0]);
  });
});

describe('accentPref', () => {
  it('accepts #rrggbb, in lower case', () => {
    expect(accentPref('#2F5FB3')).toBe('#2f5fb3');
    expect(accentPref(' #2f5fb3 ')).toBe('#2f5fb3');
  });

  it('reads everything else, and the built-in colour, as no choice', () => {
    for (const bad of [null, undefined, 3, {}, '', 'red', '#fff', '#12345g', 'url(x)', '#2f5fb3;color:red', DEFAULT_ACCENT]) {
      expect(accentPref(bad)).toBeNull();
    }
  });

  it('is applied when prefs are loaded', () => {
    expect(defaultPrefs().appearance.accent).toBeNull();
    expect(normalizePrefs({ appearance: { accent: '#2F5FB3' } }).appearance.accent).toBe('#2f5fb3');
    expect(normalizePrefs({ appearance: { accent: '</style><script>' } }).appearance.accent).toBeNull();
    expect(normalizePrefs({ appearance: { appOpacity: 50 } }).appearance.accent).toBeNull();
    const breaks = normalizePrefs({ appearance: { accentShort: '#2F7D4A', accentLong: DEFAULT_ACCENTS.long_break } }).appearance;
    expect(breaks).toMatchObject({ accent: null, accentShort: '#2f7d4a', accentLong: null });
    const again = normalizePrefs(JSON.parse(JSON.stringify(normalizePrefs({ appearance: { accent: '#2f5fb3' } }))));
    expect(again.appearance.accent).toBe('#2f5fb3');
  });
});

describe('accentCss and useAccent', () => {
  afterEach(() => {
    document.getElementById('pk-accent')?.remove();
    app.prefs = defaultPrefs();
  });

  it('writes nothing for the built-in colours', () => {
    expect(accentCss(null, false)).toBe('');
    expect(accentCss(undefined, true)).toBe('');
    expect(accentCss({ accent: 'not a colour', accentShort: null }, false)).toBe('');
    expect(accentCss({ accent: DEFAULT_ACCENTS.focus, accentShort: DEFAULT_ACCENTS.short_break, accentLong: DEFAULT_ACCENTS.long_break }, false)).toBe('');
  });

  it('writes only colours, whatever is stored', () => {
    const css = accentCss({ accent: '#2f5fb3' }, false);
    expect(css).toMatch(/^html:root\[data-theme\] \{ (--[a-z-]+: #[0-9a-f]{6}; ?){4}\}$/);
    expect(css).toContain('--focus-accent:');
  });

  it('each phase writes its own tokens and leaves the others alone', () => {
    const css = accentCss({ accentShort: '#2f7d4a', accentLong: '#6a4fc4' }, true);
    expect(css).not.toContain('--focus-');
    for (const name of ['--short-accent', '--short-soft', '--short-fill', '--on-short-fill', '--long-accent', '--long-soft', '--long-fill', '--on-long-fill']) {
      expect(css).toContain(`${name}:`);
    }
    expect(css).toContain(accentTokens('#2f7d4a', true).accent);
  });

  it('every phase offers its built-in colour first, once', () => {
    for (const slot of ACCENT_SLOTS) {
      const presets = accentPresets(slot.phase);
      expect(presets[0]).toBe(DEFAULT_ACCENTS[slot.phase]);
      expect(new Set(presets).size).toBe(presets.length);
    }
  });

  it('adds, updates and removes its style element with the preference and the theme', async () => {
    const scope = effectScope();
    scope.run(() => useAccent());
    expect(document.getElementById('pk-accent')).toBeNull();

    app.prefs.theme = 'light';
    app.prefs.appearance = { ...app.prefs.appearance, accent: '#2f5fb3' };
    await nextTick();
    const light = document.getElementById('pk-accent')?.textContent ?? '';
    expect(light).toContain(accentTokens('#2f5fb3', false).accent);

    app.prefs.theme = 'dark';
    await nextTick();
    const dark = document.getElementById('pk-accent')?.textContent ?? '';
    expect(dark).toContain(accentTokens('#2f5fb3', true).accent);
    expect(document.querySelectorAll('#pk-accent')).toHaveLength(1);

    app.prefs.appearance = { ...app.prefs.appearance, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(document.getElementById('pk-accent')).toBeNull();
    scope.stop();
  });
});
