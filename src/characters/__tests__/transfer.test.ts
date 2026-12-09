// Adding characters from files, keeping them in the preferences, exporting them: every check an
// untrusted file goes through, and the round trip export → import.
import { describe, expect, it } from 'vitest';
import templateManifest from '../_template/manifest.json';
import templateSvg from '../_template/character.svg?raw';
import { loadAllBundled } from '../bundled';
import { validateCharacter } from '../validate';
import {
  MAX_IMPORTED_CHARACTERS,
  PKC_BUNDLE_MAX_BYTES,
  bundleFileName,
  bundleText,
  checkCharacter,
  collisionOf,
  customizedCharacter,
  idProblem,
  normalizeImportedCharacters,
  parseJsonSafely,
  readCharacterFiles,
  sanitizeCharacterSvg,
  withImported,
  withoutImported,
  type CheckResult,
  type CleanCharacter,
} from '../transfer';
import { t } from '@/i18n';
import type { CharacterConfig, CharacterManifest, ImportedCharacter } from '@/types';

// Every bundled character's artwork, fetched once (only the cat ships in the entry chunk).
const BUNDLED = await loadAllBundled();

const errors = t.customize.transfer.errors;

/** The template character under its own id: the smallest valid character there is. */
function manifest(overrides: Partial<CharacterManifest> & Record<string, unknown> = {}): CharacterManifest {
  return { ...(JSON.parse(JSON.stringify(templateManifest)) as CharacterManifest), id: 'pallina', name: 'Pallina', ...overrides };
}

const bundle = (m: unknown = manifest(), svg: string = templateSvg, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ pkc: 1, manifest: m, svg, ...extra });

const read = (...texts: string[]): CheckResult =>
  readCharacterFiles(texts.map((text, i) => ({ name: `file-${i}`, text })));

function ok(result: CheckResult): CleanCharacter {
  if (!result.ok) throw new Error(`expected a valid character, got: ${result.errors.join(' | ')}`);
  return result.character;
}

function refused(result: CheckResult): string[] {
  if (result.ok) throw new Error('expected the character to be refused');
  return result.errors;
}

/** The template artwork with something put just before the closing tag. */
const withExtra = (markup: string) => templateSvg.replace('</svg>', `${markup}</svg>`);

/** Nested `<use>`: 10^7 shapes from about 4 KB. Harmless markup, and it would freeze every page that draws it. */
function useBomb(levels = 7, fan = 10): string {
  let defs = '<defs><g id="b0"><path d="M0 0h1" stroke="#000000"/></g>';
  for (let i = 1; i <= levels; i++) defs += `<g id="b${i}">${`<use href="#b${i - 1}"/>`.repeat(fan)}</g>`;
  return `${defs}</defs><use href="#b${levels}"/>`;
}

describe('reading the files the user picked', () => {
  it('accepts a .pkc.json bundle and gives back the sanitized artwork with a clean manifest', () => {
    const character = ok(read(bundle()));
    expect(character.manifest).toEqual(manifest());
    expect(character.svg).toContain('data-pk="1"');
    // Comments are not artwork: the sanitizer drops them, and the result is still a valid character.
    expect(character.svg).not.toContain('<!--');
    expect(validateCharacter(character.svg, character.manifest)).toEqual([]);
  });

  it('accepts character.svg and manifest.json picked together, in either order, with a byte-order mark', () => {
    const a = ok(read(templateSvg, JSON.stringify(manifest())));
    const b = ok(read(`﻿${JSON.stringify(manifest())}`, `﻿${templateSvg}`));
    expect(a).toEqual(b);
    expect(a.manifest.id).toBe('pallina');
  });

  it('drops the fields it does not know, in the bundle and in the manifest', () => {
    const m = { ...manifest(), homepage: 'https://example.com', colors: [{ ...manifest().colors[0], extra: true }] };
    const character = ok(read(bundle(m, templateSvg, { signature: 'x', note: { deep: 1 } })));
    expect(Object.keys(character.manifest).sort()).toEqual(['author', 'colors', 'id', 'kind', 'license', 'name', 'pkc', 'variants']);
    expect(Object.keys(character.manifest.colors[0]).sort()).toEqual(['default', 'label', 'presets', 'slot']);
  });

  it('says what is missing when only one of the two loose files was picked', () => {
    expect(refused(read(templateSvg))).toEqual([errors.missingManifest]);
    expect(refused(read(JSON.stringify(manifest())))).toEqual([errors.missingSvg]);
    expect(refused(read(templateSvg, templateSvg))).toEqual([errors.selection]);
    expect(refused(read(bundle(), bundle(), bundle()))).toEqual([errors.selection]);
    expect(refused(readCharacterFiles([]))).toEqual([errors.selection]);
  });

  it('refuses what is not JSON or not a character', () => {
    expect(refused(readCharacterFiles([{ name: 'gatto.pkc.json', text: '{ non è json' }]))).toEqual([errors.notJson('gatto.pkc.json')]);
    expect(refused(readCharacterFiles([{ name: 'storico.json', text: '{"format":"pomodoro-paws","sessions":[]}' }])))
      .toEqual([errors.notCharacter('storico.json')]);
    expect(refused(readCharacterFiles([{ name: 'x.json', text: '[1,2]' }]))).toEqual([errors.notCharacter('x.json')]);
    expect(refused(read(JSON.stringify({ pkc: 1, manifest: manifest() })))).toEqual([errors.notCharacter('file-0')]);
    expect(refused(read(JSON.stringify({ pkc: 1, manifest: 'x', svg: templateSvg })))).toEqual([errors.notCharacter('file-0')]);
  });

  it('refuses a newer or unknown format version', () => {
    expect(refused(read(JSON.stringify({ pkc: 2, manifest: manifest(), svg: templateSvg })))).toEqual([errors.newerVersion('2')]);
    expect(refused(read(JSON.stringify({ pkc: '1', manifest: manifest(), svg: templateSvg })))).toEqual([errors.notCharacter('file-0')]);
    expect(refused(read(JSON.stringify({ manifest: manifest(), svg: templateSvg })))).toEqual([errors.notCharacter('file-0')]);
    expect(refused(read(bundle(manifest({ pkc: 3 as 1 }))))).toEqual([errors.newerVersion('3')]);
    expect(refused(read(templateSvg, JSON.stringify(manifest({ pkc: 2 as 1 }))))).toEqual([errors.newerVersion('2')]);
  });

  it('refuses a file over the size limit before parsing it', () => {
    const huge = bundle(manifest(), withExtra(`<g>${'<path d="M0 0"/>'.repeat(6000)}</g>`));
    expect(huge.length).toBeGreaterThan(PKC_BUNDLE_MAX_BYTES);
    expect(refused(read(huge))).toEqual([errors.tooLarge(80)]);
    // Two loose files count together.
    const big = withExtra(`<g>${'<path d="M0 0"/>'.repeat(3500)}</g>`);
    expect(refused(read(big, `${JSON.stringify(manifest())}${' '.repeat(30_000)}`))).toEqual([errors.tooLarge(80)]);
  });

  it.each([
    ['a script', '<script>alert(1)</script>'],
    ['an event handler', '<g onload="alert(1)"/>'],
    ['an external reference', '<use href="https://example.com/a.svg#x"/>'],
    ['an external xlink reference', '<use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="//example.com/x.svg#a"/>'],
    ['a style that fetches', '<rect width="1" height="1" style="fill:url(https://example.com/x.png)"/>'],
    ['a fill that fetches', '<rect width="1" height="1" fill="url(https://example.com/x#a)"/>'],
    ['a javascript: link', '<a href="javascript:alert(1)"><rect width="1" height="1"/></a>'],
    ['a foreignObject', '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>'],
    ['an embedded image', '<image href="data:image/png;base64,AAAA"/>'],
    ['a style sheet', '<style>@import url(https://example.com/x.css);</style>'],
    ['a fetching CSS function', '<rect width="1" height="1" style="fill:image-set(x 1x)"/>'],
  ])('refuses artwork with %s, with the validator saying why, and stores nothing', (_what, markup) => {
    const problems = refused(read(bundle(manifest(), withExtra(markup))));
    expect(problems[0]).toBe(errors.invalid);
    expect(problems.length).toBeGreaterThan(1);
  });

  it('refuses a drawing that would freeze the page: nested <use> copies, reference cycles', () => {
    expect(refused(read(bundle(manifest(), withExtra(useBomb()))))).toEqual(
      expect.arrayContaining([expect.stringContaining('elements once every <use> copy')]),
    );
    expect(refused(read(bundle(manifest(), withExtra('<g id="a"><use href="#a"/></g>'))))).toEqual(
      expect.arrayContaining([expect.stringContaining('leads back to itself')]),
    );
  });

  it('refuses a DOCTYPE or entity declarations', () => {
    const doctype = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaa">]>${templateSvg}`;
    expect(refused(read(bundle(manifest(), doctype)))).toEqual([errors.doctype]);
  });

  it('ignores prototype-pollution keys and never lets them reach a prototype', () => {
    const text = '{"pkc":1,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},'
      + `"manifest":${JSON.stringify(manifest()).replace('{', '{"__proto__":{"polluted":true},')},`
      + `"svg":${JSON.stringify(templateSvg)}}`;
    const character = ok(read(text));
    expect(Object.hasOwn(character.manifest, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(character.manifest)).toBe(Object.prototype);
    const parsed = parseJsonSafely('{"a":{"__proto__":{"x":1},"constructor":2,"b":3}}') as { a: Record<string, unknown> };
    expect(Object.keys(parsed.a)).toEqual(['b']);
  });

  it('refuses reserved names as id, slot, group or option', () => {
    expect(refused(read(bundle(manifest({ id: 'constructor' }))))).toContain(errors.reserved('constructor'));
    expect(refused(read(bundle(manifest({ id: 'prototype' }))))).toContain(errors.reserved('prototype'));
  });

  it('refuses texts that are too long to be names', () => {
    expect(refused(read(bundle(manifest({ name: 'x'.repeat(201) }))))).toContain(errors.tooLong('name', 200));
  });

  it('refuses control characters and bidirectional overrides in the texts the app shows', () => {
    const rlo = String.fromCharCode(0x202e);
    const isolate = String.fromCharCode(0x2067);
    expect(refused(read(bundle(manifest({ author: `${rlo}ossoR adA` }))))).toContain(errors.controlChars('author'));
    expect(refused(read(bundle(manifest({ name: 'Pal\nlina' }))))).toContain(errors.controlChars('name'));
    expect(refused(read(bundle(manifest({ license: `MIT${String.fromCharCode(0)}` }))))).toContain(errors.controlChars('license'));
    const colors = [{ ...manifest().colors[0], label: `${isolate}Corpo` }];
    expect(refused(read(bundle(manifest({ colors }))))).toContain(errors.controlChars('colors[0].label'));
    // Right-to-left names are welcome, and so are the plain direction marks.
    ok(read(bundle(manifest({ author: `${String.fromCharCode(0x0639, 0x0644, 0x064a)} ${String.fromCharCode(0x200f)}` }))));
  });
});

describe('the sanitizer, as text', () => {
  it('is the engine one, and cleaning twice changes nothing', () => {
    const once = sanitizeCharacterSvg(withExtra('<!-- nota --><?xml-stylesheet href="x.css"?><g onclick="x()"><script>1</script></g>'));
    expect(once).not.toBeNull();
    expect(once).not.toMatch(/script|onclick|nota|xml-stylesheet/);
    expect(sanitizeCharacterSvg(once!)).toBe(once);
    expect(sanitizeCharacterSvg('<html/>')).toBeNull();
  });
});

describe('collisions and the stored list', () => {
  const pallina = ok(read(bundle()));
  const entry = (id: string, at = 1): ImportedCharacter => ({ manifest: manifest({ id }), svg: pallina.svg, addedAtMs: at });

  it('refuses the id of a bundled character, asks before replacing an added one, stops at the cap', () => {
    expect(collisionOf('cat', {})).toBe('bundled');
    expect(collisionOf('pallina', {})).toBe('new');
    expect(collisionOf('pallina', { pallina: entry('pallina') })).toBe('replace');
    const full = Object.fromEntries(Array.from({ length: MAX_IMPORTED_CHARACTERS }, (_, i) => [`p${i}`, entry(`p${i}`)]));
    expect(collisionOf('pallina', full)).toBe('full');
    // Replacing one is still possible when the list is full.
    expect(collisionOf('p3', full)).toBe('replace');
    // An inherited key is not an added character.
    expect(collisionOf('constructor', {})).toBe('new');
  });

  it('adds, replaces in place and removes', () => {
    const one = withImported({}, pallina, 100);
    expect(one.pallina.addedAtMs).toBe(100);
    expect(one.pallina.svg).toBe(pallina.svg);
    const renamed = { ...pallina, manifest: { ...pallina.manifest, name: 'Pallina 2' } };
    const replaced = withImported(one, renamed, 500);
    expect(replaced.pallina.manifest.name).toBe('Pallina 2');
    expect(replaced.pallina.addedAtMs).toBe(100);
    expect(withoutImported(replaced, 'pallina')).toEqual({});
    expect(withoutImported(replaced, 'other')).toEqual(replaced);
  });
});

describe('normalizeImportedCharacters (every load of the preferences)', () => {
  const pallina = ok(read(bundle()));
  const good = (id = 'pallina', at = 5): ImportedCharacter => ({ manifest: manifest({ id }), svg: pallina.svg, addedAtMs: at });

  it('keeps valid entries as they are', () => {
    const stored = { pallina: good() };
    expect(normalizeImportedCharacters(stored)).toEqual(stored);
    expect(normalizeImportedCharacters(normalizeImportedCharacters(stored))).toEqual(stored);
  });

  it('returns an empty list for anything that is not a map', () => {
    for (const raw of [null, undefined, 'x', 3, [], [good()]]) expect(normalizeImportedCharacters(raw)).toEqual({});
  });

  it('drops hostile or broken entries, never repairs them', () => {
    const hostile = JSON.parse(JSON.stringify({
      ok: good('ok'),
      script: { ...good('script'), svg: withExtra('<script>alert(1)</script>') },
      handler: { ...good('handler'), svg: pallina.svg.replace('<svg ', '<svg onload="alert(1)" ') },
      external: { ...good('external'), svg: withExtra('<use href="https://example.com/a.svg#x"/>') },
      styled: { ...good('styled'), svg: withExtra('<rect width="1" height="1" style="fill:url(http://x/y)"/>') },
      bomb: { ...good('bomb'), svg: withExtra(useBomb()) },
      mismatch: good('another-id'),
      cat: good('cat'),
      Upper: good('Upper'),
      notobject: 'x',
      nosvg: { manifest: manifest({ id: 'nosvg' }) },
      badmanifest: { manifest: 'x', svg: pallina.svg },
      huge: { ...good('huge'), svg: 'x'.repeat(200_000) },
    }));
    // JSON.parse keeps "__proto__" as an own key: it must not become an entry or a prototype.
    const raw = JSON.parse(`{"__proto__":${JSON.stringify(good('pallina'))},"constructor":${JSON.stringify(good('constructor'))},${JSON.stringify(hostile).slice(1)}`);
    const out = normalizeImportedCharacters(raw);
    expect(Object.keys(out)).toEqual(['ok']);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('cleans what it keeps: unknown fields go, a bad date becomes 0', () => {
    const raw = { pallina: { ...good(), addedAtMs: 'ieri', extra: 1, manifest: { ...manifest(), extra: { a: 1 } } } };
    const out = normalizeImportedCharacters(raw);
    expect(out.pallina.addedAtMs).toBe(0);
    expect(Object.keys(out.pallina).sort()).toEqual(['addedAtMs', 'manifest', 'svg']);
    expect(out.pallina.manifest).toEqual(manifest());
  });

  it('keeps at most the cap, the oldest first', () => {
    const raw = Object.fromEntries(
      Array.from({ length: MAX_IMPORTED_CHARACTERS + 5 }, (_, i) => [`p${i}`, good(`p${i}`, 1000 - i)]),
    );
    const out = normalizeImportedCharacters(raw);
    expect(Object.keys(out)).toHaveLength(MAX_IMPORTED_CHARACTERS);
    expect(out.p28).toBeDefined();
    expect(out.p0).toBeUndefined();
  });

  it('survives an entry that cannot even be serialized', () => {
    const cyclic: Record<string, unknown> = { ...good('cyclic') };
    (cyclic.manifest as Record<string, unknown>).self = cyclic.manifest;
    expect(normalizeImportedCharacters({ cyclic, ok: good('ok') })).toEqual({ ok: good('ok') });
  });
});

describe('export', () => {
  it('names the file after the id', () => {
    expect(bundleFileName('volpe-mia')).toBe('volpe-mia.pkc.json');
  });

  it('checks the id typed for a copy', () => {
    expect(idProblem('cat-mio')).toBeNull();
    expect(idProblem('')).toBe(errors.idRequired);
    expect(idProblem('Gatto')).toBe(errors.idFormat);
    expect(idProblem('1gatto')).toBe(errors.idFormat);
    expect(idProblem('gatto mio')).toBe(errors.idFormat);
    expect(idProblem('cat')).toBe(errors.idBundled);
    expect(idProblem('constructor')).toBe(errors.reserved('constructor'));
    expect(idProblem(`a${'b'.repeat(64)}`)).toBe(errors.idTooLong(64));
  });

  it('an added character exported as it is re-imports to the very same thing', () => {
    const pallina = ok(read(bundle()));
    const again = ok(read(bundleText(pallina)));
    expect(again).toEqual(pallina);
  });

  it.each(BUNDLED.map((asset) => [asset.manifest.id, asset] as const))(
    '%s: the original re-imports cleanly (and collides with the bundled one)',
    (id, asset) => {
      const text = bundleText({ manifest: asset.manifest, svg: asset.svg });
      expect(text.length).toBeLessThan(PKC_BUNDLE_MAX_BYTES);
      const again = ok(read(text));
      expect(again.manifest).toEqual(asset.manifest);
      expect(collisionOf(id, {})).toBe('bundled');
    },
  );

  it.each(BUNDLED.map((asset) => [asset.manifest.id, asset] as const))(
    '%s: with my colours and shapes, the copy re-imports cleanly next to the original',
    (id, asset) => {
      const { manifest: base } = asset;
      // Every colour changed, every group on its last option.
      const config: CharacterConfig = {
        id,
        colors: Object.fromEntries(base.colors.map((c, i) => [c.slot, ['#123456', '#fedcba', '#3a7d44'][i % 3]])),
        variants: Object.fromEntries(base.variants.map((v) => [v.group, v.options[v.options.length - 1].id])),
      };
      const copy = ok(customizedCharacter(asset, config, { id: `${id}-mio`, name: `${base.name} su misura` }));
      const again = ok(read(bundleText(copy)));
      expect(collisionOf(again.manifest.id, {})).toBe('new');
      expect(again.manifest.id).toBe(`${id}-mio`);
      expect(again.manifest.name).toBe(`${base.name} su misura`);
      expect(again.manifest.author).toBe(base.author);
      expect(again.manifest.license).toBe(base.license);
      for (const slot of again.manifest.colors) {
        expect(slot.default).toBe(config.colors[slot.slot]);
        const original = base.colors.find((c) => c.slot === slot.slot)!;
        // The original colour stays one click away.
        expect(slot.presets).toContain(original.default);
      }
      for (const group of again.manifest.variants) expect(group.default).toBe(config.variants[group.group]);
    },
  );

  it('rewrites the standalone look: the chosen shape is visible in the file, the others hidden', () => {
    const cat = BUNDLED.find((a) => a.manifest.id === 'cat')!;
    const group = cat.manifest.variants[0];
    const choice = group.options.find((o) => o.id !== group.default)!.id;
    const copy = ok(customizedCharacter(cat, { id: 'cat', colors: {}, variants: { [group.group]: choice } }, { id: 'cat-mio', name: 'Gatto' }));
    const doc = new DOMParser().parseFromString(copy.svg, 'image/svg+xml');
    const shown = Array.from(doc.querySelectorAll(`[data-pk-variant-group="${group.group}"]`))
      .filter((el) => el.getAttribute('display') !== 'none' && !el.closest('[display="none"]'))
      .map((el) => el.getAttribute('data-pk-variant'));
    expect(new Set(shown)).toEqual(new Set([choice]));
    // Colours not changed keep the artist's own paint; the manifest is untouched there.
    expect(copy.manifest.colors).toEqual(cat.manifest.colors);
  });

  it('ignores colours and shapes the manifest does not know', () => {
    const cat = BUNDLED.find((a) => a.manifest.id === 'cat')!;
    const copy = ok(customizedCharacter(cat, { id: 'cat', colors: { nope: '#000000', constructor: 'x' }, variants: { nope: 'x' } }, { id: 'cat-mio', name: 'Gatto' }));
    expect(copy.manifest.colors.map((c) => c.slot)).toEqual(cat.manifest.colors.map((c) => c.slot));
  });

  it('a copy with an unusable id or name is refused by the same checks as any import', () => {
    const cat = BUNDLED.find((a) => a.manifest.id === 'cat')!;
    expect(customizedCharacter(cat, { id: 'cat', colors: {}, variants: {} }, { id: 'Gatto Mio', name: 'x' }).ok).toBe(false);
    expect(customizedCharacter(cat, { id: 'cat', colors: {}, variants: {} }, { id: 'cat-mio', name: '' }).ok).toBe(false);
  });
});

describe('checkCharacter', () => {
  it('needs both parts', () => {
    expect(refused(checkCharacter(undefined, manifest()))).toEqual([errors.missingSvg]);
    expect(refused(checkCharacter(templateSvg, null))).toEqual([errors.missingManifest]);
  });
});
