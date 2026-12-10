import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  return { app: reactive({ prefs: { background: { id: 'paper', color: null as string | null } } }) };
});

import { BACKGROUNDS, contrast, getBackground, luminance, tones } from '@/backgrounds';
import BackgroundLayer from '@/components/BackgroundLayer.vue';
import BackgroundPicker from '@/components/BackgroundPicker.vue';
import { app } from '@/stores/app';

const prefs = app.prefs as { background: { id: string; color: string | null } };

/** Text colours of tokens.css that may sit directly on the background, read from the file so a
 *  palette change cannot leave this test checking stale values. */
const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
function textTokens(selector: string): string[] {
  for (const block of tokensCss.split('}')) {
    const [head, body] = block.split('{');
    if (body === undefined || head.trim().split('\n').at(-1)?.trim() !== selector) continue;
    const pick = (name: string) => body.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})\\s*;`, 'i'))?.[1];
    const found = [pick('--text'), pick('--text-muted')];
    if (found.every(Boolean)) return found as string[];
  }
  throw new Error(`no --text/--text-muted in ${selector}`);
}
const LIGHT_TEXT = textTokens(':root');
const DARK_TEXT = textTokens(":root[data-theme='dark']");
/** Tints a user could pick with the free colour input, the hostile ones included. */
const TINTS = ['#000000', '#ffffff', '#0000ff', '#ff0000', '#00ff00', '#ffff00', '#808080', '#f6c1a8', '#3d342c'];

/** How many comma-separated items a CSS value has, ignoring commas inside parentheses. */
function topLevelItems(value: string): number {
  let depth = 0;
  let items = 1;
  for (const char of value) {
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === ',' && depth === 0) items += 1;
  }
  expect(depth).toBe(0);
  return items;
}

beforeEach(() => {
  prefs.background = { id: 'paper', color: null };
});

describe('backgrounds', () => {
  it('offers eight backgrounds with unique ids, Italian labels and a default tint', () => {
    expect(BACKGROUNDS).toHaveLength(8);
    expect(new Set(BACKGROUNDS.map((b) => b.id)).size).toBe(8);
    expect(BACKGROUNDS.map((b) => b.id)).toEqual(['paper', 'dots', 'picnic', 'dawn', 'rain', 'shelf', 'night', 'plain']);
    for (const background of BACKGROUNDS) {
      expect(background.label.trim()).not.toBe('');
      expect(background.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('every background is pure CSS in both themes: gradients only, no files, no network', () => {
    for (const background of BACKGROUNDS) {
      for (const dark of [false, true]) {
        const css = background.css(background.color, dark);
        expect(css['background-color']).toMatch(/^#[0-9a-f]{6}$/);
        expect(css['background-image']).not.toMatch(/url\(|https?:|data:/);
        if (background.id !== 'plain') expect(css['background-image']).toContain('gradient(');
        const count = topLevelItems;
        const layers = css['background-image'] === 'none' ? 1 : count(css['background-image']);
        expect(count(css['background-size'])).toBe(layers);
        expect(count(css['background-position'])).toBe(layers);
        expect(count(css['background-repeat'])).toBe(layers);
      }
    }
  });

  it('light and dark variants differ, and the tint changes the result', () => {
    for (const background of BACKGROUNDS) {
      const light = background.css(background.color, false);
      const dark = background.css(background.color, true);
      expect(luminance(light['background-color'])).toBeGreaterThan(0.6);
      expect(luminance(dark['background-color'])).toBeLessThan(0.08);
      expect(background.css('#4a57a8', false)['background-color']).not.toBe(light['background-color']);
    }
  });

  it('keeps AA contrast for page text on every tone, whatever tint is chosen', () => {
    for (const tint of TINTS) {
      const light = tones(tint, false);
      for (const tone of [light.base, light.soft, light.deep, light.spark, light.glow]) {
        for (const text of LIGHT_TEXT) expect(contrast(text, tone), `${text} on ${tone} (tint ${tint})`).toBeGreaterThanOrEqual(4.5);
      }
      const dark = tones(tint, true);
      for (const tone of [dark.base, dark.soft, dark.deep, dark.glow]) {
        for (const text of DARK_TEXT) expect(contrast(text, tone), `${text} on ${tone} (tint ${tint})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('survives a malformed tint and falls back to paper for an unknown id', () => {
    expect(getBackground('nope').id).toBe('paper');
    expect(getBackground('night').id).toBe('night');
    for (const background of BACKGROUNDS) {
      expect(background.css('not-a-colour', false)['background-color']).toMatch(/^#[0-9a-f]{6}$/);
      expect(background.css('#abc', true)['background-color']).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('the shelf has a thumbnail of its own: the board and the pots fall inside a 56 px swatch', () => {
    const shelf = getBackground('shelf');
    expect(shelf.preview).toBeTypeOf('function');
    const full = shelf.css(shelf.color, false);
    const small = shelf.preview!(shelf.color, false);
    // The page drawing is unchanged: a 280 x 240 tile from the top-left corner.
    expect(full['background-size'].split(', ')[0]).toBe('280px 240px');
    expect(full['background-position'].split(', ')[0]).toBe('0 0');
    expect(full['background-image']).toContain('ellipse 22px 17px at 62px 216px');
    // The thumbnail: the same layers on a tile no taller than a swatch-and-a-half, hung from the bottom.
    expect(topLevelItems(small['background-image'])).toBe(topLevelItems(full['background-image']));
    const [width, height] = small['background-size'].split(', ')[0].split(' ').map(parseFloat);
    expect(width).toBeLessThanOrEqual(96);
    expect(height).toBeLessThanOrEqual(84);
    for (const position of small['background-position'].split(', ')) expect(position).toBe('0 100%');
    expect(small['background-color']).toBe(full['background-color']);
  });

  it('the picker paints each thumbnail with the preview where there is one', () => {
    const w = mount(BackgroundPicker, { props: { modelValue: { id: 'paper', color: null } } });
    const swatches = w.findAll('.swatch');
    const index = BACKGROUNDS.findIndex((b) => b.id === 'shelf');
    const shelf = swatches[index].attributes('style') ?? '';
    expect(shelf).toContain('0px 100%');
    expect(shelf).toContain('84px 72px');
    // The others are drawn as on the page.
    expect(swatches[0].attributes('style')).toContain('22px 22px');
  });
});

describe('BackgroundLayer', () => {
  it('paints the chosen background as a decorative layer', () => {
    prefs.background = { id: 'dots', color: null };
    const w = mount(BackgroundLayer);
    const layer = w.find('.background');
    expect(layer.attributes('aria-hidden')).toBe('true');
    expect(layer.attributes('data-background')).toBe('dots');
    expect(layer.attributes('style')).toContain('background-color');
  });

  it('follows the preference, the tint override and the theme', async () => {
    const w = mount(BackgroundLayer, { props: { dark: false } });
    const colour = () => (w.find('.background').element as HTMLElement).style.backgroundColor;
    const paper = colour();

    prefs.background = { id: 'paper', color: '#4a57a8' };
    await w.vm.$nextTick();
    const tinted = colour();
    expect(tinted).not.toBe(paper);

    await w.setProps({ dark: true });
    expect(colour()).not.toBe(tinted);

    prefs.background = { id: 'missing', color: null };
    await w.vm.$nextTick();
    expect(w.find('.background').attributes('data-background')).toBe('paper');
  });
});
