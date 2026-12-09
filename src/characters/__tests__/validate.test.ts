import { describe, expect, it } from 'vitest';
import type { CharacterManifest } from '@/types';
import { PKC_MAX_BYTES, PKC_MAX_DRAWN_ELEMENTS, parseSvg } from '../engine';
import { getCharacter, listCharacters } from '../registry';
import { loadAllBundled } from '../bundled';
import { drawnElementCount, validateCharacter } from '../validate';
import templateSvg from '../_template/character.svg?raw';
import templateManifest from '../_template/manifest.json';

// The artwork of every bundled character is fetched on demand; the checks below need all of it.
await loadAllBundled();

const folders = import.meta.glob('../*/manifest.json', { import: 'default', eager: true }) as Record<string, CharacterManifest>;

/** A small valid character that the negative tests break one rule at a time. */
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1">
  <circle cx="100" cy="110" r="70" fill="#88ccaa" stroke="#559977" data-pk-fill="body" data-pk-stroke="body-dark"/>
  <g data-pk-variant-group="hat" data-pk-variant="none"/>
  <g data-pk-variant-group="hat" data-pk-variant="cap" display="none"><rect x="70" y="30" width="60" height="20" fill="#333333"/></g>
  <g data-pk-eye="1" data-pk-eye-range="4"><circle cx="80" cy="100" r="5" fill="#222222" data-pk-pupil="1"/></g>
  <g data-pk-eye="1" data-pk-eye-range="4 5"><circle cx="120" cy="100" r="5" fill="#222222" data-pk-pupil="1"/></g>
  <path data-pk-state="done" display="none" d="M10 10 L20 20" stroke="#ffcc00"/>
</svg>`;

function manifest(): CharacterManifest {
  return {
    pkc: 1,
    id: 'blob',
    name: 'Blob',
    kind: 'animal',
    author: 'Alain Martini',
    license: 'MIT',
    colors: [{ slot: 'body', label: 'Corpo', default: '#88ccaa', presets: ['#88ccaa', '#ffaa88'] }],
    variants: [
      {
        group: 'hat',
        label: 'Cappello',
        default: 'none',
        options: [
          { id: 'none', label: 'Nessuno' },
          { id: 'cap', label: 'Berretto' },
        ],
      },
    ],
  };
}

/** Validate after editing the SVG text and/or the manifest; returns all problems joined. */
function problems(editSvg: (svg: string) => string = (s) => s, editManifest: (m: CharacterManifest) => unknown = (m) => m): string {
  return validateCharacter(editSvg(SVG), editManifest(manifest())).join('\n');
}

describe('bundled characters', () => {
  const characters = listCharacters();

  it('includes the cat, first', () => {
    expect(characters.length).toBeGreaterThan(0);
    expect(characters[0].id).toBe('cat');
  });

  it.each(characters.map((m) => [m.id]))('%s is a valid PKC v1 character', (id) => {
    const asset = getCharacter(id);
    expect(asset.manifest.id).toBe(id);
    expect(validateCharacter(asset.svg, asset.manifest)).toEqual([]);
  });

  it('every character folder is named after its manifest id', () => {
    for (const [path, m] of Object.entries(folders)) {
      const folder = path.split('/')[1];
      if (folder.startsWith('_')) continue;
      expect(m.id, path).toBe(folder);
    }
  });

  it('every bundled character credits its author and license', () => {
    for (const m of characters) {
      expect(m.author, m.id).toBe('Alain Martini');
      expect(m.license, m.id).toBe('MIT');
    }
  });

  it('every character declares props or expressions for focus, break and done', () => {
    for (const m of characters) {
      const { svg } = getCharacter(m.id);
      for (const state of ['focus', 'break', 'done']) {
        expect(new RegExp(`data-pk-state="[^"]*\\b${state}\\b`).test(svg), `${m.id}: nothing reacts to "${state}"`).toBe(true);
      }
    }
  });

  it('the cat offers the documented slots and shape groups', () => {
    const cat = getCharacter('cat').manifest;
    expect(cat.kind).toBe('animal');
    expect(cat.colors.map((c) => c.slot)).toEqual(expect.arrayContaining(['fur', 'belly', 'ear', 'accent']));
    const groups = Object.fromEntries(cat.variants.map((v) => [v.group, v.options.map((o) => o.id)]));
    expect(groups.ears).toEqual(['pointy', 'folded', 'round']);
    expect(groups.tail).toEqual(['long', 'fluffy', 'short']);
    expect(groups.pattern).toEqual(['plain', 'tabby', 'patches']);
    expect(groups.accessory).toEqual(['none', 'collar-bell', 'bow', 'scarf']);
  });
});

describe('the _template starter', () => {
  it('is valid', () => {
    expect(validateCharacter(templateSvg, templateManifest)).toEqual([]);
  });

  it('is not listed', () => {
    expect(listCharacters().some((m) => m.id === templateManifest.id || m.id.startsWith('_'))).toBe(false);
  });
});

describe('validateCharacter', () => {
  it('accepts the reference fixture', () => {
    expect(validateCharacter(SVG, manifest())).toEqual([]);
  });

  describe('document', () => {
    it('rejects text that is not XML', () => {
      expect(validateCharacter('<svg xmlns="http://www.w3.org/2000/svg"><g', manifest()).join('\n')).toMatch(/well-formed/);
    });
    it('rejects a non-SVG root', () => {
      expect(validateCharacter('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>', manifest()).join('\n')).toMatch(/<svg> root/);
    });
    it('rejects an empty file', () => {
      expect(validateCharacter('  ', manifest()).join('\n')).toMatch(/empty/);
    });
    it('requires data-pk="1" on the root', () => {
      expect(problems((s) => s.replace(' data-pk="1"', ''))).toMatch(/data-pk="1"/);
    });
    it('requires the 200 × 200 viewBox', () => {
      expect(problems((s) => s.replace('0 0 200 200', '0 0 100 100'))).toMatch(/viewBox/);
    });
    it('limits the file size', () => {
      const padding = `<!--${'x'.repeat(PKC_MAX_BYTES)}-->`;
      expect(problems((s) => s.replace('</svg>', `${padding}</svg>`))).toMatch(/limit is/);
    });
  });

  describe('what the browser draws', () => {
    /** `levels` groups, each made of `fan` copies of the one before: fan^levels shapes from a few hundred bytes. */
    const useBomb = (levels: number, fan: number) => {
      let defs = '<defs><g id="b0"><path d="M0 0h1" stroke="#000000"/></g>';
      for (let i = 1; i <= levels; i++) defs += `<g id="b${i}">${`<use href="#b${i - 1}"/>`.repeat(fan)}</g>`;
      return `${defs}</defs><use href="#b${levels}"/>`;
    };
    const count = (body: string) => {
      const root = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${body}</svg>`);
      if (!root) throw new Error('fixture is not an SVG');
      return drawnElementCount(root);
    };

    it('counts every copy a <use> makes, copies of copies included, and every redrawn clip or mask', () => {
      expect(count('<rect/><rect/>')).toBe(3);
      // The group (2) is drawn once in place and once more through the <use> (2 + 1).
      expect(count('<g id="a"><rect/></g><use href="#a"/>')).toBe(6);
      expect(count('<g id="a"><rect/></g><use xlink:href="#a"/><use href="#a"/>')).toBe(9);
      expect(count('<g id="a"><rect/></g><g id="b"><use href="#a"/><use href="#a"/></g><use href="#b"/>')).toBe(18);
      expect(count('<clipPath id="c"><rect/><rect/></clipPath><rect clip-path="url(#c)"/><rect style="mask:url( #c )"/>')).toBe(12);
      // A gradient is not drawn again per reference.
      expect(count('<linearGradient id="g"><stop/></linearGradient><rect fill="url(#g)"/>')).toBe(4);
    });

    it('treats a reference back to itself, or absurd nesting, as unmeasurable', () => {
      expect(count('<g id="a"><use href="#a"/></g>')).toBe(Infinity);
      expect(count('<clipPath id="c"><rect clip-path="url(#c)"/></clipPath>')).toBe(Infinity);
      expect(count(`${'<g>'.repeat(300)}${'</g>'.repeat(300)}`)).toBeNaN();
    });

    it('refuses nested <use> that would draw millions of shapes from a few kilobytes', () => {
      const body = useBomb(7, 10);
      expect(body.length).toBeLessThan(4096);
      expect(problems((s) => s.replace('</svg>', `${body}</svg>`))).toContain(`draws more than ${PKC_MAX_DRAWN_ELEMENTS} elements`);
    });

    it('refuses one big clip or mask referenced by many shapes', () => {
      const clip = `<clipPath id="c">${'<rect width="1" height="1"/>'.repeat(60)}</clipPath>`;
      const users = '<rect width="1" height="1" clip-path="url(#c)"/>'.repeat(60);
      expect(problems((s) => s.replace('</svg>', `${clip}${users}</svg>`))).toContain(`draws more than ${PKC_MAX_DRAWN_ELEMENTS} elements`);
    });

    it('refuses reference cycles and absurd nesting', () => {
      expect(problems((s) => s.replace('</svg>', '<g id="a"><use href="#a"/></g></svg>'))).toMatch(/leads back to itself/);
      expect(problems((s) => s.replace('</svg>', `${'<g>'.repeat(300)}${'</g>'.repeat(300)}</svg>`))).toMatch(/nested more than 256 levels/);
    });

    it('accepts a reasonable use of <use>', () => {
      expect(problems((s) => s.replace('</svg>', `${useBomb(2, 10)}</svg>`))).toBe('');
    });

    it('every bundled character stays far below the limit', () => {
      for (const { manifest: m } of listCharacters().map((c) => ({ manifest: c }))) {
        const root = parseSvg(getCharacter(m.id).svg);
        expect(root, m.id).not.toBeNull();
        expect(drawnElementCount(root as SVGSVGElement), m.id).toBeLessThan(PKC_MAX_DRAWN_ELEMENTS / 4);
      }
    });
  });

  describe('forbidden content', () => {
    const cases: [string, string, RegExp][] = [
      ['script', '<script>alert(1)</script>', /<script> is not allowed/],
      ['foreignObject', '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>', /<foreignObject> is not allowed/],
      ['style', '<style>@import url(https://example.com/x.css);</style>', /<style> is not allowed/],
      ['image', '<image href="data:image/png;base64,AAAA" width="10" height="10"/>', /<image> is not allowed/],
      ['text', '<text x="10" y="10">ciao</text>', /<text> is not allowed/],
      ['SMIL animation', '<circle r="3"><animate attributeName="r" to="9" dur="1s"/></circle>', /<animate> is not allowed/],
      ['nested svg', '<svg viewBox="0 0 10 10"/>', /nested <svg>/],
      ['event handler', '<circle r="3" onclick="alert(1)"/>', /attribute onclick/],
      ['external href', '<use href="https://example.com/a.svg#x"/>', /attribute href/],
      ['external xlink:href', '<use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="other.svg#x"/>', /attribute xlink:href/],
      ['external url()', '<circle r="3" fill="url(https://example.com/p.svg#g)"/>', /attribute fill/],
      ['javascript: value', '<circle r="3" style="background: url(javascript:alert(1))"/>', /attribute style/],
      ['image-set() in a style', `<circle r="3" style="background-image:image-set('https://example.com/a.png' 1x)"/>`, /attribute style/],
      ['image-set() as a cursor', '<circle r="3" style="cursor:image-set(url(https://example.com/c.png) 1x), auto"/>', /attribute style/],
      ['a prefixed image-set() mask', '<circle r="3" style="-webkit-mask-image:-webkit-image-set(url(#a) 1x)"/>', /attribute style/],
      ['a custom property carrying a URL', '<circle r="3" style="--u:url(https://example.com/x.png);fill:var(--u)"/>', /attribute style/],
      ['image-set() in a presentation attribute', `<circle r="3" cursor="image-set('https://example.com/c.png' 1x), auto"/>`, /attribute cursor/],
    ];
    it.each(cases)('rejects %s', (_name, snippet, expected) => {
      expect(problems((s) => s.replace('</svg>', `${snippet}</svg>`))).toMatch(expected);
    });

    it('rejects image-set() on the root', () => {
      expect(problems((s) => s.replace('data-pk="1"', `data-pk="1" style="background-image:image-set('https://example.com/a.png' 1x)"`)))
        .toMatch(/attribute style/);
    });

    it('accepts slot variables, transforms and local references in styles', () => {
      const snippet = '<defs><clipPath id="k"><circle r="9"/></clipPath></defs>' +
        '<g style="clip-path:url(#k)"><circle r="3" style="fill:var(--pk-body, #88ccaa);transform:translate(2px, 1px) rotate(4deg)"/></g>';
      expect(validateCharacter(SVG.replace('</svg>', `${snippet}</svg>`), manifest())).toEqual([]);
    });

    it('rejects an event handler on the root', () => {
      expect(problems((s) => s.replace('data-pk="1"', 'data-pk="1" onload="alert(1)"'))).toMatch(/attribute onload/);
    });

    it('accepts same-document references', () => {
      const defs = '<defs><clipPath id="c"><circle cx="100" cy="110" r="70"/></clipPath><circle id="dot" r="2"/></defs>';
      const uses = '<g clip-path="url(#c)"><use href="#dot"/></g>';
      expect(validateCharacter(SVG.replace('</svg>', `${defs}${uses}</svg>`), manifest())).toEqual([]);
    });
  });

  describe('colors', () => {
    it('reports a slot used in the SVG but missing from the manifest', () => {
      expect(problems((s) => s.replace('</svg>', '<circle r="3" fill="#ff0000" data-pk-fill="nose"/></svg>'))).toMatch(
        /slot "nose" is used but not declared/,
      );
    });
    it('reports a manifest slot the SVG never uses', () => {
      expect(
        problems(undefined, (m) => ({ ...m, colors: [...m.colors, { slot: 'tail', label: 'Coda', default: '#112233' }] })),
      ).toMatch(/slot "tail" is never used/);
    });
    it('counts a derived shade as a use of its base slot', () => {
      const svg = SVG.replace(' fill="#88ccaa"', '').replace(' data-pk-fill="body"', '');
      expect(validateCharacter(svg, manifest())).toEqual([]);
    });
    it('requires a #rrggbb default', () => {
      for (const bad of ['red', '#abc', '#12345g', 'rgb(0,0,0)', 7]) {
        expect(problems(undefined, (m) => ({ ...m, colors: [{ ...m.colors[0], default: bad }] }))).toMatch(/default: must be a #rrggbb/);
      }
    });
    it('requires #rrggbb presets', () => {
      expect(problems(undefined, (m) => ({ ...m, colors: [{ ...m.colors[0], presets: ['#fff'] }] }))).toMatch(/presets/);
    });
    it('rejects a slot named like a derived shade', () => {
      expect(problems(undefined, (m) => ({ ...m, colors: [{ ...m.colors[0], slot: 'body-dark' }] }))).toMatch(/reserved shade suffix/);
    });
    it('rejects duplicate slots', () => {
      expect(problems(undefined, (m) => ({ ...m, colors: [m.colors[0], m.colors[0]] }))).toMatch(/declared twice/);
    });
    it('requires a plain standalone color next to a slot', () => {
      expect(problems((s) => s.replace(' fill="#88ccaa"', ''))).toMatch(/needs a plain fill/);
      expect(problems((s) => s.replace('fill="#88ccaa"', 'fill="var(--pk-body, #88ccaa)"'))).toMatch(/needs a plain fill/);
      expect(problems((s) => s.replace('fill="#88ccaa"', 'fill="none"'))).toMatch(/needs a plain fill/);
    });
    it('accepts the standalone color in an inline style, as Inkscape writes it', () => {
      const svg = SVG.replace('fill="#88ccaa" stroke="#559977"', 'style="fill:#88ccaa;stroke:#559977;stroke-width:4"');
      expect(svg).not.toBe(SVG);
      expect(validateCharacter(svg, manifest())).toEqual([]);
    });

    const withGradient = (stops: string, onGradient = '') =>
      SVG.replace('</svg>', `<defs><linearGradient id="g"${onGradient}>${stops}</linearGradient></defs><circle r="3" fill="url(#g)"/></svg>`);

    it('accepts a slot on a gradient stop, which needs a plain stop-color', () => {
      const good = withGradient('<stop offset="0" stop-color="#88ccaa" data-pk-fill="body"/><stop offset="1" style="stop-color:#559977" data-pk-fill="body-dark"/>');
      expect(validateCharacter(good, manifest())).toEqual([]);
      expect(validateCharacter(withGradient('<stop offset="0" data-pk-fill="body"/>'), manifest()).join('\n'))
        .toMatch(/needs a plain stop-color/);
      expect(validateCharacter(withGradient('<stop offset="0" fill="#88ccaa" data-pk-fill="body"/>'), manifest()).join('\n'))
        .toMatch(/needs a plain stop-color/);
    });
    it('counts a slot used only on a stop as used', () => {
      const svg = withGradient('<stop offset="0" stop-color="#88ccaa" data-pk-fill="body"/>')
        .replace(' data-pk-fill="body" data-pk-stroke="body-dark"/>', '/>');
      expect(validateCharacter(svg, manifest())).toEqual([]);
    });
    it('rejects data-pk-stroke on a stop', () => {
      expect(validateCharacter(withGradient('<stop offset="0" stop-color="#88ccaa" data-pk-stroke="body"/>'), manifest()).join('\n'))
        .toMatch(/gradient stop.*data-pk-fill/);
    });
    it('rejects colour hooks on elements that are never painted', () => {
      expect(validateCharacter(withGradient('<stop offset="0" stop-color="#88ccaa"/>', ' fill="#88ccaa" data-pk-fill="body"'), manifest()).join('\n'))
        .toMatch(/<linearGradient[^>]*> is never painted/);
      for (const tag of ['radialGradient', 'defs', 'clipPath', 'mask', 'title', 'desc']) {
        const svg = SVG.replace('</svg>', `<${tag} fill="#88ccaa" data-pk-fill="body"/></svg>`);
        expect(validateCharacter(svg, manifest()).join('\n'), tag).toMatch(/is never painted/);
      }
    });
  });

  describe('variants', () => {
    it('reports a group drawn but not declared', () => {
      expect(problems(undefined, (m) => ({ ...m, variants: [] }))).toMatch(/group "hat" is used but not declared/);
    });
    it('reports an option drawn but not declared', () => {
      expect(
        problems((s) => s.replace('</svg>', '<g data-pk-variant-group="hat" data-pk-variant="crown" display="none"/></svg>')),
      ).toMatch(/"hat\/crown" is not an option/);
    });
    it('reports an option declared but not drawn', () => {
      expect(
        problems(undefined, (m) => ({
          ...m,
          variants: [{ ...m.variants[0], options: [...m.variants[0].options, { id: 'crown', label: 'Corona' }] }],
        })),
      ).toMatch(/"hat\/crown" has no element/);
    });
    it('requires the default to be one of the options', () => {
      expect(problems(undefined, (m) => ({ ...m, variants: [{ ...m.variants[0], default: 'crown' }] }))).toMatch(
        /default: must be one of the option ids/,
      );
    });
    it('requires at least two options', () => {
      expect(
        problems(undefined, (m) => ({ ...m, variants: [{ ...m.variants[0], options: [m.variants[0].options[0]] }] })),
      ).toMatch(/at least two options/);
    });
    it('requires both attributes on a variant element', () => {
      expect(problems((s) => s.replace('</svg>', '<g data-pk-variant="cap" display="none"/></svg>'))).toMatch(
        /needs both data-pk-variant-group and data-pk-variant/,
      );
    });
    it('requires non-default variants to be hidden in the file', () => {
      expect(problems((s) => s.replace('data-pk-variant="cap" display="none"', 'data-pk-variant="cap"'))).toMatch(
        /not part of the default idle look/,
      );
    });
    it('requires the default variant to be visible in the file', () => {
      expect(problems((s) => s.replace('data-pk-variant="none"', 'data-pk-variant="none" display="none"'))).toMatch(
        /must not be hidden/,
      );
    });
    it('accepts style="display:none" as hidden', () => {
      const svg = SVG.replace('data-pk-variant="cap" display="none"', 'data-pk-variant="cap" style="display:none"');
      expect(validateCharacter(svg, manifest())).toEqual([]);
    });
  });

  describe('states', () => {
    it('rejects unknown states', () => {
      expect(problems((s) => s.replace('data-pk-state="done"', 'data-pk-state="done party"'))).toMatch(/must list one or more of/);
    });
    it('requires non-idle elements to be hidden in the file', () => {
      expect(problems((s) => s.replace('data-pk-state="done" display="none"', 'data-pk-state="done"'))).toMatch(
        /not part of the default idle look/,
      );
    });
    it('requires idle elements to be visible in the file', () => {
      expect(problems((s) => s.replace('data-pk-state="done"', 'data-pk-state="idle done"'))).toMatch(/must not be hidden/);
    });
  });

  describe('eyes', () => {
    const noEyes = (s: string) => s.replace(/<g data-pk-eye[\s\S]*?<\/g>/g, '');

    it('requires at least one eye with a pupil', () => {
      expect(problems(noEyes)).toMatch(/at least one data-pk-eye/);
    });
    it('asks plants for a face too', () => {
      expect(problems(noEyes, (m) => ({ ...m, kind: 'plant' }))).toMatch(/a plant needs a face too/);
    });
    it('reports an eye without a pupil', () => {
      expect(problems((s) => s.replace(' data-pk-pupil="1"', ''))).toMatch(/has no data-pk-pupil/);
    });
    it('reports a pupil outside an eye', () => {
      expect(problems((s) => s.replace('</svg>', '<circle r="2" fill="#000000" data-pk-pupil="1"/></svg>'))).toMatch(
        /must be inside a data-pk-eye/,
      );
    });
    it('checks the range', () => {
      for (const bad of ['abc', '-2', '4 5 6', '40', '0']) {
        expect(problems((s) => s.replace('data-pk-eye-range="4"', `data-pk-eye-range="${bad}"`))).toMatch(/data-pk-eye-range/);
      }
    });
    it('makes the range optional', () => {
      expect(validateCharacter(SVG.replace(' data-pk-eye-range="4"', ''), manifest())).toEqual([]);
    });
  });

  describe('motion hooks', () => {
    const add = (snippet: string) => (s: string) => s.replace('</svg>', `${snippet}</svg>`);

    it('accepts every documented animation', () => {
      for (const anim of ['breathe', 'sway', 'bob', 'wag', 'float', 'wiggle']) {
        const svg = add(`<g data-pk-anim="${anim}" data-pk-origin="100 180" data-pk-speed="1.5" data-pk-phase="0.5"/>`)(SVG);
        expect(validateCharacter(svg, manifest())).toEqual([]);
      }
    });
    it('rejects unknown animations', () => {
      expect(problems(add('<g data-pk-anim="spin"/>'))).toMatch(/data-pk-anim="spin"/);
    });
    it('checks origin, speed and phase', () => {
      expect(problems(add('<g data-pk-anim="wag" data-pk-origin="100"/>'))).toMatch(/data-pk-origin/);
      expect(problems(add('<g data-pk-anim="wag" data-pk-speed="9"/>'))).toMatch(/data-pk-speed/);
      expect(problems(add('<g data-pk-anim="wag" data-pk-phase="2"/>'))).toMatch(/data-pk-phase/);
      expect(problems(add('<g data-pk-origin="1 2"/>'))).toMatch(/without data-pk-anim/);
    });
    it('rejects a transform attribute on an element the engine moves', () => {
      expect(problems(add('<g data-pk-anim="bob" transform="translate(4 4)"/>'))).toMatch(/cannot have a transform attribute/);
      expect(problems((s) => s.replace('data-pk-pupil="1"', 'data-pk-pupil="1" transform="scale(2)"'))).toMatch(
        /cannot have a transform attribute/,
      );
    });
    it('rejects data-pk-origin under a transformed ancestor, where it is no longer in viewBox units', () => {
      expect(problems(add('<g transform="translate(20 0)"><g data-pk-anim="wag" data-pk-origin="100 180"/></g>')))
        .toMatch(/data-pk-origin but sits inside <g>, which has a transform/);
      expect(problems(add('<g transform="scale(2)"><g><path data-pk-anim="sway" data-pk-origin="10 10" d="M0 0"/></g></g>')))
        .toMatch(/has a transform/);
      // A transformed ancestor is fine without data-pk-origin (the default pivot is the element's own box).
      expect(problems(add('<g transform="translate(20 0)"><g data-pk-anim="wag"/></g>'))).toBe('');
      // And so is data-pk-origin with no transform above it.
      expect(problems(add('<g><g data-pk-anim="wag" data-pk-origin="100 180"/></g>'))).toBe('');
    });
    it('rejects two motion roles on one element', () => {
      expect(problems(add('<g data-pk-anim="bob" data-pk-blink="1"/>'))).toMatch(/only one of/);
    });
  });

  describe('manifest', () => {
    it('rejects anything that is not an object', () => {
      expect(validateCharacter(SVG, null).join('\n')).toMatch(/must be a JSON object/);
      expect(validateCharacter(SVG, 'cat').join('\n')).toMatch(/must be a JSON object/);
    });
    it('checks the header fields', () => {
      expect(problems(undefined, (m) => ({ ...m, pkc: 2 }))).toMatch(/manifest\.pkc/);
      expect(problems(undefined, (m) => ({ ...m, id: 'My Cat' }))).toMatch(/manifest\.id/);
      expect(problems(undefined, (m) => ({ ...m, name: '' }))).toMatch(/manifest\.name/);
      expect(problems(undefined, (m) => ({ ...m, kind: 'robot' }))).toMatch(/manifest\.kind/);
      expect(problems(undefined, (m) => ({ ...m, author: undefined }))).toMatch(/manifest\.author/);
      expect(problems(undefined, (m) => ({ ...m, license: ' ' }))).toMatch(/manifest\.license/);
    });
    it('requires the color and variant lists', () => {
      expect(problems(undefined, (m) => ({ ...m, colors: undefined }))).toMatch(/manifest\.colors/);
      expect(problems(undefined, (m) => ({ ...m, variants: {} }))).toMatch(/manifest\.variants/);
    });
  });
});
