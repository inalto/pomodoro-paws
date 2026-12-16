// See-through windows: where the sliders appear, what they write, what <html> and the mini panel get,
// and the arithmetic behind the promise that text stays AA whatever is behind the window.
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Read from disk: Vitest does not hand style sheets to tests (`?raw` of a .css file is empty).
const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

const flags = vi.hoisted(() => ({ tauri: false }));
const webview = vi.hoisted(() => ({ setBackgroundColor: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => webview }));

vi.mock('@/config', async (original) => ({
  ...(await original<typeof import('@/config')>()),
  get IS_TAURI() {
    return flags.tauri;
  },
}));

vi.mock('@/stores/app', async () => {
  const { reactive, computed } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  const state = reactive({
    prefs: defaultPrefs(),
    timer: { phase: 'focus', status: 'idle', duration_ms: 1_500_000 },
    remainingMs: 1_500_000,
  });
  return {
    app: state,
    progress: computed(() => 0),
    start: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    savePrefs: vi.fn(async (patch: object) => {
      Object.assign(state.prefs, patch);
    }),
  };
});
vi.mock('@/mini', () => ({ closeMini: vi.fn(async () => {}) }));
vi.mock('@/components/CharacterView.vue', () => ({
  default: { name: 'CharacterView', props: ['config', 'state', 'size', 'interactive', 'label'], template: '<div />' },
}));

import { contrast } from '@/backgrounds';
import { __resetCommitForTests } from '@/commit';
import TranslucencyControls from '@/components/TranslucencyControls.vue';
import MiniPage from '@/pages/MiniPage.vue';
import { defaultPrefs, normalizePrefs } from '@/prefs';
import { app, savePrefs } from '@/stores/app';
import { SURFACE_FLOOR, surfaceOpacity, translucencySupport, useTranslucency } from '@/translucency';

const state = app as unknown as { prefs: ReturnType<typeof defaultPrefs> };
const tid = (id: string) => `[data-testid="${id}"]`;

const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
};
const ORIGINAL_UA = navigator.userAgent;

function platform(tauri: boolean, ua: string): void {
  flags.tauri = tauri;
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

beforeEach(() => {
  webview.setBackgroundColor.mockClear();
  state.prefs = defaultPrefs();
  vi.mocked(savePrefs).mockClear();
  __resetCommitForTests();
});

afterEach(() => {
  platform(false, ORIGINAL_UA);
  const root = document.documentElement;
  delete root.dataset.translucent;
  root.removeAttribute('style');
});

// ---------------------------------------------------------------------------

/** The colours one theme block of tokens.css declares (first declaration of each name wins). */
function themeTokens(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const blocks = tokensCss.split('}');
  for (const block of blocks) {
    const [head, body] = block.split('{');
    if (body === undefined || head.trim().split('\n').at(-1)?.trim() !== selector) continue;
    for (const match of body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
      out[match[1]] ??= match[2];
    }
  }
  return out;
}

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** `fg` at `alpha` over `bg`, the way a compositor blends it (per channel, in sRGB). */
function over(fg: string, alpha: number, bg: string): string {
  const [a, b] = [rgb(fg), rgb(bg)];
  return `#${a.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}

describe('the surface floor keeps AA over any desktop', () => {
  it('reads the tokens', () => {
    expect(tokensCss.length).toBeGreaterThan(1000);
  });
  const light = themeTokens(':root');
  const dark = { ...light, ...themeTokens(":root[data-theme='dark']") };
  const TEXT = ['--text', '--text-muted', '--danger', '--focus-accent', '--short-accent', '--long-accent', '--success'];
  const GRAPHICS = ['--border-strong', '--tomato', '--heat-3', '--heat-4'];

  it.each([['light', light], ['dark', dark]])('%s theme: every text colour on a surface at the floor', (_name, tokens) => {
    const alpha = SURFACE_FLOOR / 100;
    expect(tokens['--surface-opaque']).toBe(tokens['--surface']);
    for (const desktop of ['#000000', '#ffffff']) {
      const behind = over(tokens['--surface'], alpha, desktop);
      for (const name of TEXT) {
        expect(tokens[name], name).toMatch(/^#/);
        expect(contrast(tokens[name], behind), `${name} over ${desktop}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const name of GRAPHICS) {
        expect(contrast(tokens[name], behind), `${name} over ${desktop}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it.each([['light', light], ['dark', dark]])('%s theme: text on a filled focus control is AA', (_name, tokens) => {
    const fill = tokens['--focus-fill'] ?? tokens['--focus-accent'];
    expect(contrast(tokens['--on-focus-fill'], fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('the floor is not decorative: well below it the light theme would fail', () => {
    // The brand red (--focus-accent) is the light text colour closest to the limit.
    const behind = over(light['--surface'], 0.8, '#000000');
    expect(contrast(light['--focus-accent'], behind)).toBeLessThan(4.5);
  });

  it('surfaces never go below the floor, and follow the background above it', () => {
    expect(surfaceOpacity(30)).toBe(SURFACE_FLOOR);
    expect(surfaceOpacity(0)).toBe(SURFACE_FLOOR);
    expect(surfaceOpacity(95)).toBe(95);
    expect(surfaceOpacity(100)).toBe(100);
    expect(surfaceOpacity(140)).toBe(100);
  });
});

// ---------------------------------------------------------------------------

describe('translucencySupport', () => {
  it.each([
    ['browser build on Windows', false, UA.windows, { app: false, mini: false }],
    ['browser build on a Mac', false, UA.mac, { app: false, mini: false }],
    ['desktop app on Windows', true, UA.windows, { app: true, mini: true }],
    ['desktop app on macOS (main window stays opaque)', true, UA.mac, { app: false, mini: true }],
    ['desktop app on Linux (main window stays opaque)', true, UA.linux, { app: false, mini: true }],
    ['Android app', true, UA.android, { app: false, mini: false }],
    ['iPhone app', true, UA.iphone, { app: false, mini: false }],
  ])('%s', (_name, tauri, ua, expected) => {
    platform(tauri, ua);
    expect(translucencySupport()).toEqual(expected);
  });
});

describe('TranslucencyControls', () => {
  it('shows nothing where nothing can be see-through (browser, phones)', () => {
    const w = mount(TranslucencyControls, { props: { support: { app: false, mini: false } } });
    expect(w.find(tid('translucency')).exists()).toBe(false);
  });

  it('detects the platform by itself: nothing in the browser build', () => {
    platform(false, UA.windows);
    expect(mount(TranslucencyControls).find(tid('translucency')).exists()).toBe(false);
    platform(true, UA.windows);
    const w = mount(TranslucencyControls);
    expect(w.find(tid('appOpacity')).exists()).toBe(true);
    expect(w.find(tid('miniOpacity')).exists()).toBe(true);
  });

  it('offers only the mini slider where the main window cannot be see-through', () => {
    const w = mount(TranslucencyControls, { props: { support: { app: false, mini: true } } });
    expect(w.find(tid('appOpacity')).exists()).toBe(false);
    expect(w.find(tid('miniOpacity')).exists()).toBe(true);
  });

  it('labels each slider, states its range and value, and describes it', () => {
    const w = mount(TranslucencyControls, { props: { support: { app: true, mini: true } } });
    const slider = w.get<HTMLInputElement>(tid('appOpacity'));
    const label = w.get(`label[for="${slider.attributes('id')}"]`);
    expect(label.text()).toBe('Opacità dello sfondo dell’app');
    expect(slider.attributes('type')).toBe('range');
    expect([slider.attributes('min'), slider.attributes('max')]).toEqual(['30', '100']);
    expect(slider.element.value).toBe('100');
    expect(slider.attributes('aria-valuetext')).toBe('100%, opaco');
    expect(w.get(tid('appOpacity-value')).text()).toBe('100%, opaco');
    for (const id of slider.attributes('aria-describedby')!.split(' ')) {
      expect(w.find(`[id="${id}"]`).text()).not.toBe('');
    }
    const mini = w.get<HTMLInputElement>(tid('miniOpacity'));
    expect([mini.attributes('min'), mini.attributes('max')]).toEqual(['0', '100']);
  });

  it('saves at once, keeps the other value, and shows the new one', async () => {
    const w = mount(TranslucencyControls, { props: { support: { app: true, mini: true } } });
    await w.get(tid('appOpacity')).setValue('40');
    expect(savePrefs).toHaveBeenLastCalledWith({ appearance: { appOpacity: 40, miniOpacity: 100, accent: null, accentShort: null, accentLong: null } });
    await nextTick();
    expect(w.get(tid('appOpacity-value')).text()).toBe('40%');
    expect(w.get(tid('appOpacity')).attributes('aria-valuetext')).toBe('40%');

    await w.get(tid('miniOpacity')).setValue('0');
    expect(savePrefs).toHaveBeenLastCalledWith({ appearance: { appOpacity: 40, miniOpacity: 0, accent: null, accentShort: null, accentLong: null } });
  });
});

// ---------------------------------------------------------------------------

describe('useTranslucency: what <html> gets', () => {
  let hosts: ReturnType<typeof mount>[] = [];
  afterEach(() => {
    for (const w of hosts) w.unmount();
    hosts = [];
  });
  function host(active = ref(true)) {
    const w = mount(defineComponent({
      setup() {
        useTranslucency(active);
        return () => h('div');
      },
    }));
    hosts.push(w);
    return w;
  }
  function close(w: ReturnType<typeof mount>) {
    hosts = hosts.filter((other) => other !== w);
    w.unmount();
  }
  const root = () => document.documentElement;

  it('nothing at all at 100 %: an opaque window is exactly what it always was', () => {
    platform(true, UA.windows);
    host();
    expect(root().dataset.translucent).toBeUndefined();
    expect(root().style.getPropertyValue('--pk-bg-opacity')).toBe('');
    expect(root().style.getPropertyValue('--pk-surface-mix')).toBe('');
  });

  it('the background opacity, and surfaces held at the floor, live as the preference changes', async () => {
    platform(true, UA.windows);
    const w = host();
    state.prefs.appearance = { appOpacity: 40, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(root().dataset.translucent).toBe('true');
    expect(root().style.getPropertyValue('--pk-bg-opacity')).toBe('0.4');
    expect(root().style.getPropertyValue('--pk-surface-mix')).toBe(`${SURFACE_FLOOR}%`);

    state.prefs.appearance = { appOpacity: 95, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(root().style.getPropertyValue('--pk-surface-mix')).toBe('95%');

    state.prefs.appearance = { appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(root().dataset.translucent).toBeUndefined();

    state.prefs.appearance = { appOpacity: 50, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    close(w);
    expect(root().dataset.translucent, 'cleaned up with its window').toBeUndefined();
  });

  it('makes the webview see-through only while the page is, and opaque in the page colour again', async () => {
    platform(true, UA.windows);
    host();
    await flushPromises();
    expect(webview.setBackgroundColor, 'the host already painted it opaque').not.toHaveBeenCalled();

    state.prefs.appearance = { appOpacity: 70, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await flushPromises();
    expect(webview.setBackgroundColor).toHaveBeenLastCalledWith([0, 0, 0, 0]);
    state.prefs.appearance = { appOpacity: 40, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await flushPromises();
    expect(webview.setBackgroundColor, 'once per change of state, not per step').toHaveBeenCalledTimes(1);

    state.prefs.appearance = { appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await flushPromises();
    expect(webview.setBackgroundColor).toHaveBeenLastCalledWith([0xfb, 0xf3, 0xe6, 255]);
  });

  it('never touches the webview where the main window is not see-through', async () => {
    state.prefs.appearance = { appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null };
    for (const [tauri, ua] of [[false, UA.windows], [true, UA.mac], [true, UA.linux], [true, UA.android]] as const) {
      platform(tauri, ua);
      host();
    }
    await flushPromises();
    expect(webview.setBackgroundColor).not.toHaveBeenCalled();
  });

  it('never touches the webview of the mini window: not on a theme change, not when it closes', async () => {
    // The mini window runs the same App (route #/mini, `active` false). Its webview must stay as
    // the host built it, transparent; Windows refuses the call there anyway (capabilities).
    platform(true, UA.windows);
    state.prefs.appearance = { appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null };
    const w = host(ref(false));
    await flushPromises();
    state.prefs.theme = 'dark';
    await flushPromises();
    state.prefs.theme = 'light';
    await flushPromises();
    close(w);
    await flushPromises();
    expect(webview.setBackgroundColor).not.toHaveBeenCalled();
  });

  it('in the main window a theme change repaints the opaque webview in the new page colour', async () => {
    platform(true, UA.windows);
    const w = host();
    state.prefs.theme = 'dark';
    await flushPromises();
    expect(webview.setBackgroundColor).toHaveBeenLastCalledWith([0x24, 0x1f, 0x1b, 255]);
    state.prefs.appearance = { appOpacity: 50, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await flushPromises();
    expect(webview.setBackgroundColor).toHaveBeenLastCalledWith([0, 0, 0, 0]);
    close(w);
    await flushPromises();
    expect(webview.setBackgroundColor, 'opaque again when the page goes').toHaveBeenLastCalledWith([0x24, 0x1f, 0x1b, 255]);
  });

  it('does nothing where the main window is opaque, nor in the mini window', async () => {
    state.prefs.appearance = { appOpacity: 30, miniOpacity: 0, accent: null, accentShort: null, accentLong: null };
    for (const [tauri, ua] of [[false, UA.windows], [true, UA.mac], [true, UA.android]] as const) {
      platform(tauri, ua);
      const w = host();
      expect(root().dataset.translucent, ua).toBeUndefined();
      close(w);
    }
    platform(true, UA.windows);
    const active = ref(false);
    host(active);
    expect(root().dataset.translucent).toBeUndefined();
    active.value = true;
    await nextTick();
    expect(root().dataset.translucent).toBe('true');
  });

  it('a damaged stored value never makes anything see-through', () => {
    for (const raw of [{ appOpacity: 'x' }, { appOpacity: Number.NaN }, null, [], { appOpacity: 5 }]) {
      const appearance = normalizePrefs({ appearance: raw }).appearance;
      expect(appearance.appOpacity).toBeGreaterThanOrEqual(30);
      expect(appearance.appOpacity).toBeLessThanOrEqual(100);
    }
  });
});

describe('MiniPage: the panel', () => {
  const card = (w: ReturnType<typeof mount>) => w.get('[data-test="mini-card"]');

  it('is the opaque square it has always been by default', () => {
    platform(true, UA.windows);
    const w = mount(MiniPage);
    expect(card(w).classes()).not.toContain('is-translucent');
    expect(card(w).attributes('style') ?? '').toBe('');
    w.unmount();
  });

  it('fades to the chosen opacity, with the time on a plate at the floor', async () => {
    platform(true, UA.mac);
    state.prefs.appearance = { appOpacity: 100, miniOpacity: 0, accent: null, accentShort: null, accentLong: null };
    const w = mount(MiniPage);
    expect(card(w).classes()).toContain('is-translucent');
    const style = (card(w).element as HTMLElement).style;
    expect(style.getPropertyValue('--pk-panel')).toBe('0');
    expect(style.getPropertyValue('--pk-readout')).toBe(String(SURFACE_FLOOR / 100));
    expect(w.get('[data-test="mini-readout"]').find('[data-test="mini-time"]').exists()).toBe(true);

    // Above the floor the plate follows the panel.
    state.prefs.appearance = { appOpacity: 100, miniOpacity: 95, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(style.getPropertyValue('--pk-panel')).toBe('0.95');
    expect(style.getPropertyValue('--pk-readout')).toBe('0.95');

    state.prefs.appearance = { appOpacity: 100, miniOpacity: 100, accent: null, accentShort: null, accentLong: null };
    await nextTick();
    expect(card(w).classes()).not.toContain('is-translucent');
    w.unmount();
  });

  it('fades with `opacity` only, never with color-mix(): older system WebKit (macOS, Linux) would drop the plate', () => {
    // A background built with color-mix() and var() is not rejected when parsed, so no fallback
    // declaration helps: where color-mix() is unknown it computes to `transparent`, and the time
    // would lie on the bare desktop. e2e/translucency.spec.ts checks what Chromium draws.
    const sfc = readFileSync(resolve(process.cwd(), 'src/pages/MiniPage.vue'), 'utf8');
    const css = sfc.slice(sfc.indexOf('<style')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/color-mix\(/);
    expect(css).toMatch(/opacity: var\(--pk-panel, 1\);/);
    expect(css).toMatch(/opacity: var\(--pk-readout\);/);
  });

  it('stays opaque in the browser Picture-in-Picture window and in the browser build', () => {
    state.prefs.appearance = { appOpacity: 100, miniOpacity: 20, accent: null, accentShort: null, accentLong: null };
    platform(true, UA.windows);
    const pip = mount(MiniPage, { props: { pip: true } });
    expect(card(pip).classes()).not.toContain('is-translucent');
    pip.unmount();
    platform(false, UA.windows);
    const web = mount(MiniPage);
    expect(card(web).classes()).not.toContain('is-translucent');
    web.unmount();
  });
});
