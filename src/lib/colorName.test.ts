import { describe, expect, it } from 'vitest';
import { listCharacters } from '@/characters/registry';
import { colorName, colorNames } from '@/lib/colorName';

describe('colorName', () => {
  it.each([
    ['#000000', 'nero'],
    ['#ffffff', 'bianco'],
    ['#888888', 'grigio'],
    ['#222222', 'grigio scuro'],
    ['#d9d9d9', 'grigio chiaro'],
    ['#ff0000', 'rosso'],
    ['#c9413a', 'rosso'],
    ['#f0a36b', 'arancione'],
    ['#f5a040', 'arancione'],
    ['#6b4a3a', 'marrone'],
    ['#2b201b', 'marrone scuro'],
    ['#fff3e0', 'crema'],
    ['#ffff00', 'giallo'],
    ['#f6c94f', 'giallo'],
    ['#00ff00', 'verde'],
    ['#2f6f44', 'verde scuro'],
    ['#5f9a63', 'verde'],
    ['#5aa9a0', 'verde acqua'],
    ['#4f8fc4', 'azzurro'],
    ['#0000ff', 'blu'],
    ['#7d68b8', 'viola'],
    ['#c9b8ef', 'lilla'],
    ['#ff00ff', 'fucsia'],
    ['#f2a8b8', 'rosa'],
  ])('%s is "%s"', (hex, name) => {
    expect(colorName(hex)).toBe(name);
  });

  it('never answers with the hex code for a real colour, whatever its case', () => {
    for (const hex of ['#F0A36B', '#0a0b0c', '#abcdef', '#123456', '#fedcba']) {
      expect(colorName(hex)).not.toMatch(/#|[0-9]/);
    }
  });

  it('gives back what is not a colour unchanged', () => {
    expect(colorName('rosso')).toBe('rosso');
    expect(colorName('#12')).toBe('#12');
  });

  it('numbers the swatches of a row that would be named alike', () => {
    expect(colorNames(['#fff3e0', '#fff5e4', '#ff0000', '#fff6ea'])).toEqual(['crema', 'crema 2', 'rosso', 'crema 3']);
  });

  it('names every preset of every bundled character in words, uniquely within its slot', () => {
    for (const manifest of listCharacters()) {
      for (const slot of manifest.colors) {
        const row = [...new Set([slot.default, ...(slot.presets ?? [])].map((c) => c.toLowerCase()))];
        const names = colorNames(row);
        expect(new Set(names).size, `${manifest.id}/${slot.slot}`).toBe(row.length);
        for (const name of names) expect(name).toMatch(/^[a-zà-ù]+( [a-zà-ù]+)*( [0-9]+)?$/);
      }
    }
  });
});
