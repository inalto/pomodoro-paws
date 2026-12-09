import { describe, expect, it } from 'vitest';
import {
  baseSlot,
  contrast,
  hexToHsl,
  hslToHex,
  isDerivedName,
  isHexColor,
  normalizeHex,
  paletteVars,
  shade,
  slotVar,
} from '../palette';

describe('hex colors', () => {
  it('recognizes strict #rrggbb', () => {
    expect(isHexColor('#a1b2c3')).toBe(true);
    expect(isHexColor('#A1B2C3')).toBe(true);
    for (const bad of ['#abc', 'a1b2c3', '#a1b2c3ff', 'red', '', null, 12]) expect(isHexColor(bad)).toBe(false);
  });

  it('normalizes to lower-case #rrggbb', () => {
    expect(normalizeHex('#ABCDEF')).toBe('#abcdef');
    expect(normalizeHex(' #fa0 ')).toBe('#ffaa00');
    for (const bad of ['red', '#12', 'rgb(0,0,0)', 'var(--x)', undefined, {}]) expect(normalizeHex(bad)).toBeNull();
  });

  it('round-trips through HSL', () => {
    for (const hex of ['#000000', '#ffffff', '#f4b27e', '#6fae90', '#4d4744', '#ff0000', '#00ff00', '#0000ff', '#123456']) {
      expect(hslToHex(hexToHsl(hex))).toBe(hex);
    }
  });
});

describe('derived shades', () => {
  const samples = ['#f4b27e', '#fbf6ee', '#b9b4ae', '#4d4744', '#000000', '#ffffff', '#6fae90', '#f2c9d0', '#8a6248'];

  it('dark is darker, except for very dark colors where it turns lighter to stay visible', () => {
    expect(hexToHsl(shade('#f4b27e', 'dark')).l).toBeLessThan(hexToHsl('#f4b27e').l);
    expect(hexToHsl(shade('#ffffff', 'dark')).l).toBeLessThan(1);
    expect(hexToHsl(shade('#4d4744', 'dark')).l).toBeGreaterThan(hexToHsl('#4d4744').l);
    expect(hexToHsl(shade('#000000', 'dark')).l).toBeGreaterThan(0);
  });

  it('dark always differs enough from its base to draw an outline', () => {
    for (const hex of samples) expect(contrast(hex, shade(hex, 'dark')), hex).toBeGreaterThan(1.3);
  });

  it('light is lighter', () => {
    for (const hex of samples.filter((h) => h !== '#ffffff')) {
      expect(hexToHsl(shade(hex, 'light')).l, hex).toBeGreaterThan(hexToHsl(hex).l);
    }
  });

  it('ink is readable on its base color', () => {
    // 3:1 is the WCAG minimum for graphics; mid grey is the worst case.
    for (const hex of [...samples, '#808080', '#777777']) expect(contrast(hex, shade(hex, 'ink')), hex).toBeGreaterThan(3);
    for (const hex of ['#f4b27e', '#fbf6ee', '#4d4744', '#fff3e0']) expect(contrast(hex, shade(hex, 'ink')), hex).toBeGreaterThan(7);
    expect(hexToHsl(shade('#fbf6ee', 'ink')).l).toBeLessThan(0.3);
    expect(hexToHsl(shade('#4d4744', 'ink')).l).toBeGreaterThan(0.8);
  });

  it('always returns #rrggbb', () => {
    for (const hex of samples) for (const suffix of ['dark', 'light', 'ink'] as const) expect(isHexColor(shade(hex, suffix))).toBe(true);
  });
});

describe('slot names', () => {
  it('maps derived references to their base slot', () => {
    expect(baseSlot('fur')).toBe('fur');
    expect(baseSlot('fur-dark')).toBe('fur');
    expect(baseSlot('ear-inner-light')).toBe('ear-inner');
    expect(baseSlot('belly-ink')).toBe('belly');
    expect(baseSlot('darkness')).toBe('darkness');
    expect(isDerivedName('fur-dark')).toBe(true);
    expect(isDerivedName('fur')).toBe(false);
  });

  it('builds the custom properties for a palette', () => {
    expect(slotVar('fur-dark')).toBe('--pk-fur-dark');
    const vars = paletteVars({ fur: '#F4B27E', broken: 'nope' });
    expect(vars).toEqual({
      '--pk-fur': '#f4b27e',
      '--pk-fur-dark': shade('#f4b27e', 'dark'),
      '--pk-fur-light': shade('#f4b27e', 'light'),
      '--pk-fur-ink': shade('#f4b27e', 'ink'),
    });
  });
});
