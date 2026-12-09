import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterManifest } from '@/types';
import {
  CharacterEngine,
  activeEngineCount,
  isUnsafeAttribute,
  parseEyeRange,
  parseOrigin,
  pupilOffset,
  sanitizeSvg,
  sanitizedTemplate,
  type PointerMapper,
} from '../engine';
import { shade } from '../palette';
import { getCharacter, type CharacterAsset } from '../registry';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1" width="640" height="640">
  <title>Blob</title>
  <defs><clipPath id="clip"><circle cx="100" cy="110" r="70"/></clipPath></defs>
  <g data-pk-anim="breathe" data-pk-origin="100 180" data-pk-speed="2" data-pk-phase="0.25">
    <circle id="body" cx="100" cy="110" r="70" fill="#88ccaa" stroke="#559977" data-pk-fill="body" data-pk-stroke="body-dark"/>
    <circle id="spot" clip-path="url(#clip)" cx="150" cy="60" r="30" fill="#ffffff" data-pk-fill="body-light"/>
    <use id="copy" href="#spot"/>
  </g>
  <g id="hat-none" data-pk-variant-group="hat" data-pk-variant="none"/>
  <g id="hat-cap" data-pk-variant-group="hat" data-pk-variant="cap" display="none"><rect x="70" y="30" width="60" height="20" fill="#333333"/></g>
  <g id="hat-bow" data-pk-variant-group="hat" data-pk-variant="bow" style="display:none"><rect x="90" y="30" width="20" height="10" fill="#333333"/></g>
  <g id="open-eyes" data-pk-state="idle focus done">
    <g data-pk-eye="1" data-pk-eye-range="4" data-pk-blink="1"><circle id="pupil-l" cx="80" cy="100" r="5" fill="#222222" data-pk-pupil="1"/></g>
    <g data-pk-eye="1" data-pk-eye-range="6 2"><g id="pupil-r" data-pk-pupil="1"><circle cx="120" cy="100" r="5" fill="#222222"/></g></g>
  </g>
  <path id="closed-eyes" data-pk-state="break" display="none" d="M70 100 H90 M110 100 H130" stroke="#222222"/>
  <path id="laptop" data-pk-state="focus" display="none" d="M60 150 H140" stroke="#888888"/>
  <path id="sparkle" data-pk-state="done" display="none" d="M10 10 L20 20" stroke="#ffcc00"/>
</svg>`;

const MANIFEST: CharacterManifest = {
  pkc: 1,
  id: 'blob',
  name: 'Blob',
  kind: 'animal',
  author: 'Alain Martini',
  license: 'MIT',
  colors: [{ slot: 'body', label: 'Corpo', default: '#88ccaa' }],
  variants: [
    {
      group: 'hat',
      label: 'Cappello',
      default: 'none',
      options: [
        { id: 'none', label: 'Nessuno' },
        { id: 'cap', label: 'Berretto' },
        { id: 'bow', label: 'Fiocco' },
      ],
    },
  ],
};

const ASSET: CharacterAsset = { manifest: MANIFEST, svg: SVG };
/** Client pixels are viewBox units in these tests (jsdom has no layout, so the mapper is injected). */
const identity: PointerMapper = (_svg, x, y) => ({ x, y });

const engines: CharacterEngine[] = [];

function mount(options: Partial<ConstructorParameters<typeof CharacterEngine>[2]> = {}, asset: CharacterAsset = ASSET) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const engine = new CharacterEngine(host, asset, { interactive: true, reducedMotion: false, mapper: identity, ...options });
  engines.push(engine);
  const svg = host.querySelector('svg') as SVGSVGElement;
  const byId = (id: string) => host.querySelector(`[id$="-${id}"]`) as SVGElement;
  return { host, engine, svg, byId };
}

function point(type: string, x: number, y: number, pointerType = 'mouse'): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  window.dispatchEvent(event);
}

/** Run animation frames for `ms` milliseconds of fake time. */
function run(ms: number): void {
  vi.advanceTimersByTime(ms);
}

function offsetOf(el: Element): { x: number; y: number } {
  // jsdom serializes translate(4px, 0px) as translate(4px).
  const match = /translate\((-?[\d.]+)px(?:,\s*(-?[\d.]+)px)?\)/.exec((el as SVGElement).style.getPropertyValue('transform'));
  return match ? { x: Number(match[1]), y: Number(match[2] ?? 0) } : { x: 0, y: 0 };
}

const isHidden = (el: Element) => (el as SVGElement).style.getPropertyValue('display') === 'none';

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
  setHidden(false);
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-pk-engine]').forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('sanitizeSvg', () => {
  const wrap = (inner: string, rootAttrs = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 200" ${rootAttrs}>${inner}</svg>`;

  it('removes scripts', () => {
    const svg = sanitizeSvg(wrap('<script>window.hacked = true</script><g><script href="https://example.com/x.js"/></g><circle r="5"/>'));
    expect(svg?.querySelector('script')).toBeNull();
    expect(svg?.querySelector('circle')).not.toBeNull();
  });

  it('removes event handlers, on the root too', () => {
    const svg = sanitizeSvg(wrap('<circle r="5" onclick="alert(1)" ONMOUSEOVER="alert(2)"/>', 'onload="alert(0)"'));
    expect(svg?.hasAttribute('onload')).toBe(false);
    const circle = svg?.querySelector('circle');
    expect(circle?.hasAttribute('onclick')).toBe(false);
    expect(circle?.hasAttribute('ONMOUSEOVER')).toBe(false);
    expect(circle?.getAttribute('r')).toBe('5');
  });

  it('removes external references and keeps same-document ones', () => {
    const svg = sanitizeSvg(
      wrap(
        '<defs><circle id="dot" r="2"/></defs>' +
          '<use id="a" href="https://example.com/sprite.svg#cat"/>' +
          '<use id="b" xlink:href="//example.com/sprite.svg#cat"/>' +
          '<use id="c" href="javascript:alert(1)"/>' +
          '<use id="d" href="#dot"/>' +
          '<use id="e" xlink:href="#dot"/>',
      ),
    );
    expect(svg?.querySelector('#a')?.hasAttribute('href')).toBe(false);
    expect(svg?.querySelector('#b')?.hasAttribute('xlink:href')).toBe(false);
    expect(svg?.querySelector('#c')?.hasAttribute('href')).toBe(false);
    expect(svg?.querySelector('#d')?.getAttribute('href')).toBe('#dot');
    expect(svg?.querySelector('#e')?.getAttribute('xlink:href')).toBe('#dot');
  });

  it('removes url() values that leave the file and keeps local ones', () => {
    const svg = sanitizeSvg(
      wrap(
        '<circle id="a" r="5" fill="url(https://example.com/p.svg#g)"/>' +
          '<circle id="b" r="5" style="fill: url( \'http://example.com/x\' )"/>' +
          '<circle id="c" r="5" fill="url(#grad)" clip-path="url(\'#clip\')"/>',
      ),
    );
    expect(svg?.querySelector('#a')?.hasAttribute('fill')).toBe(false);
    expect(svg?.querySelector('#b')?.hasAttribute('style')).toBe(false);
    expect(svg?.querySelector('#c')?.getAttribute('fill')).toBe('url(#grad)');
    expect(svg?.querySelector('#c')?.hasAttribute('clip-path')).toBe(true);
  });

  it('removes embedded content, styles, images, text and SMIL', () => {
    const svg = sanitizeSvg(
      wrap(
        '<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="https://example.com"/></foreignObject>' +
          '<iframe/><object/><embed/><audio/><video/>' +
          '<style>@import url(https://example.com/a.css); circle{fill:red}</style>' +
          '<image href="data:image/png;base64,AAAA"/><text>ciao</text>' +
          '<a href="https://example.com"><circle r="1"/></a>' +
          '<circle id="keep" r="5"><animate attributeName="r" to="50"/><set attributeName="href" to="javascript:alert(1)"/></circle>',
      ),
    );
    for (const tag of ['foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'style', 'image', 'text', 'a', 'animate', 'set']) {
      expect(svg?.getElementsByTagName(tag).length, tag).toBe(0);
    }
    expect(svg?.querySelector('#keep')).not.toBeNull();
  });

  it('rejects documents whose root is not <svg>, and broken XML', () => {
    expect(sanitizeSvg('<html xmlns="http://www.w3.org/1999/xhtml"><body><svg/></body></html>')).toBeNull();
    expect(sanitizeSvg('<svg><circle r="5"/></svg>')).toBeNull(); // no SVG namespace
    expect(sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><g>')).toBeNull();
    expect(sanitizeSvg('not an svg')).toBeNull();
    expect(sanitizeSvg('')).toBeNull();
  });

  it('flags unsafe attributes', () => {
    expect(isUnsafeAttribute('onload', 'x()')).toBe(true);
    expect(isUnsafeAttribute('href', 'https://example.com')).toBe(true);
    expect(isUnsafeAttribute('href', '#local')).toBe(false);
    expect(isUnsafeAttribute('style', 'fill: url(#g)')).toBe(false);
    expect(isUnsafeAttribute('style', 'fill: u\\72l(x)')).toBe(true);
    expect(isUnsafeAttribute('fill', '#ff0000')).toBe(false);
    expect(isUnsafeAttribute('d', 'M0 0 L10 10')).toBe(false);
    expect(isUnsafeAttribute('data-pk-origin', '100 180')).toBe(false);
  });

  it('refuses every CSS function that is not on the short list, wherever it is written', () => {
    const fetching = [
      ['style', 'background-image:image-set(url(#a) 1x)'],
      ['style', 'background-image: image-set( "https://evil.example/x.png" 1x )'],
      ['style', 'cursor:image-set("https://evil.example/c.png" 1x), auto'],
      ['style', '-webkit-mask-image:-webkit-image-set(url(#a) 1x)'],
      ['style', 'background:image("https://evil.example/x.png")'],
      ['style', 'background:cross-fade(url(#a), url(#b))'],
      ['style', 'content:element(#x)'],
      ['style', 'background:src("https://evil.example/x.png")'],
      ['cursor', 'image-set("https://evil.example/c.png" 1x), auto'],
      ['fill', 'image-set("https://evil.example/c.png" 1x)'],
      ['mask', 'IMAGE-SET("https://evil.example/c.png" 1x)'],
    ] as const;
    for (const [name, value] of fetching) expect(isUnsafeAttribute(name, value), `${name}="${value}"`).toBe(true);
  });

  it('refuses strings and custom properties in a style, so nothing hides behind var()', () => {
    expect(isUnsafeAttribute('style', '--u: url(https://evil.example/x.png); fill: var(--u)')).toBe(true);
    expect(isUnsafeAttribute('style', 'fill:#fff;--u:image-set("https://evil.example/x.png" 1x)')).toBe(true);
    expect(isUnsafeAttribute('style', "font-family:'x'")).toBe(true);
    expect(isUnsafeAttribute('style', 'cursor:"https://evil.example/c.png"')).toBe(true);
  });

  it('keeps what characters really use', () => {
    const fine = [
      ['style', 'fill:var(--pk-fur, #f0a36b);stroke:var(--pk-fur-dark)'],
      ['style', 'fill:#88ccaa;stroke:#559977;stroke-width:4;display:none'],
      ['style', 'transform:translate(4px, 2px) rotate(12deg) scale(1.1)'],
      ['style', 'clip-path:url(#clip);opacity:calc(1 - 0.2)'],
      ['transform', 'translate(10 20) rotate(-15 100 100) scale(0.9) skewX(4) matrix(1 0 0 1 0 0)'],
      ['fill', 'rgb(240, 163, 107)'],
      ['fill', 'hsla(20, 80%, 60%, 0.5)'],
      ['fill', 'url(#gradient)'],
      ['clip-path', 'url(#clip)'],
      ['d', 'M157 106 C166 126 154 155 121 166 Z'],
      ['points', '10,10 20,20 30,10'],
    ] as const;
    for (const [name, value] of fine) expect(isUnsafeAttribute(name, value), `${name}="${value}"`).toBe(false);
  });

  it('strips image-set() and friends from the tree, on the root and on children', () => {
    const root = sanitizeSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" style="background-image:image-set('https://evil.example/a.png' 1x)">
        <circle id="a" r="5" style="cursor:image-set(url(https://evil.example/c.png) 1x), auto"/>
        <circle id="b" r="5" style="-webkit-mask-image:-webkit-image-set(url(https://evil.example/m.png) 1x)"/>
        <circle id="c" r="5" style="--u:url(https://evil.example/v.png);fill:var(--u)"/>
        <circle id="d" r="5" cursor="image-set('https://evil.example/c.png' 1x), auto"/>
        <circle id="e" r="5" style="fill:var(--pk-body, #88ccaa)" transform="translate(4 4) rotate(10)" clip-path="url(#clip)"/>
      </svg>`,
    )!;
    expect(root.hasAttribute('style')).toBe(false);
    for (const id of ['a', 'b', 'c']) expect(root.querySelector(`#${id}`)!.hasAttribute('style'), id).toBe(false);
    expect(root.querySelector('#d')!.hasAttribute('cursor')).toBe(false);
    const kept = root.querySelector('#e')!;
    expect(kept.getAttribute('style')).toBe('fill:var(--pk-body, #88ccaa)');
    expect(kept.getAttribute('transform')).toBe('translate(4 4) rotate(10)');
    expect(kept.getAttribute('clip-path')).toBe('url(#clip)');
    expect(new XMLSerializer().serializeToString(root)).not.toContain('evil.example');
  });

  it('sanitizes each artwork once and hands out the same clean tree', () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const text = SVG.replace('Blob', 'Cached blob');
    const first = sanitizedTemplate(text);
    const second = sanitizedTemplate(text);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(sanitizedTemplate('not svg')).toBeNull();
    parse.mockRestore();
  });
});

describe('pure helpers', () => {
  it('pupilOffset points at the pointer and never leaves the range', () => {
    const centre = { x: 100, y: 100 };
    expect(pupilOffset(centre, centre, 4, 4)).toEqual({ x: 0, y: 0 });
    const far = pupilOffset(centre, { x: 1000, y: 100 }, 4, 4);
    expect(far.x).toBeCloseTo(4);
    expect(far.y).toBeCloseTo(0);
    const near = pupilOffset(centre, { x: 110, y: 100 }, 4, 4);
    expect(near.x).toBeGreaterThan(0);
    expect(near.x).toBeLessThan(1);
    for (let i = 0; i < 200; i += 1) {
      const pointer = { x: Math.sin(i) * 3000, y: Math.cos(i * 1.7) * 3000 };
      const o = pupilOffset(centre, pointer, 5, 3);
      expect((o.x / 5) ** 2 + (o.y / 3) ** 2).toBeLessThanOrEqual(1.0000001);
      expect(Math.sign(o.x) === Math.sign(pointer.x - 100) || Math.abs(o.x) < 1e-9).toBe(true);
    }
  });

  it('parses eye ranges and origins', () => {
    expect(parseEyeRange(null)).toEqual({ rx: 4, ry: 4 });
    expect(parseEyeRange('5')).toEqual({ rx: 5, ry: 5 });
    expect(parseEyeRange('3.5 5')).toEqual({ rx: 3.5, ry: 5 });
    expect(parseEyeRange('wide')).toBeNull();
    expect(parseEyeRange('-1')).toBeNull();
    expect(parseOrigin('130 172')).toEqual({ x: 130, y: 172 });
    expect(parseOrigin('130')).toBeNull();
    expect(parseOrigin(null)).toBeNull();
  });
});

describe('CharacterEngine', () => {
  describe('mounting', () => {
    it('renders the sanitized SVG inline, as a decorative image', () => {
      const { host, svg } = mount();
      expect(host.children.length).toBe(1);
      expect(svg.classList.contains('pk-root')).toBe(true);
      expect(svg.getAttribute('viewBox')).toBe('0 0 200 200');
      expect(svg.hasAttribute('width')).toBe(false);
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.querySelector('title')).toBeNull();
    });

    it('never injects scripts or handlers from the file', () => {
      const dirty = SVG.replace('</svg>', '<script>window.pkHacked = 1</script><circle r="1" onclick="x()"/></svg>').replace(
        'data-pk="1"',
        'data-pk="1" onload="window.pkHacked = 2"',
      );
      const { host } = mount({}, { manifest: MANIFEST, svg: dirty });
      expect(host.querySelector('script')).toBeNull();
      expect(host.innerHTML).not.toMatch(/onclick|onload/);
      expect((window as unknown as { pkHacked?: number }).pkHacked).toBeUndefined();
    });

    it('leaves the host empty for something that is not an SVG', () => {
      const { host, engine } = mount({}, { manifest: MANIFEST, svg: '<p>ciao</p>' });
      expect(host.children.length).toBe(0);
      expect(() => {
        engine.setConfig({ id: 'blob', colors: {}, variants: {} });
        engine.setState('focus');
        engine.setOptions({ reducedMotion: true });
        engine.destroy();
      }).not.toThrow();
    });

    it('injects its stylesheet once per document', () => {
      mount();
      mount();
      mount();
      expect(document.querySelectorAll('style[data-pk-engine]').length).toBe(1);
    });

    it('gives each instance its own ids and rewrites the references', () => {
      const a = mount();
      const b = mount();
      const ids = (root: Element) => Array.from(root.querySelectorAll('[id]')).map((el) => el.id);
      expect(ids(a.svg).filter((id) => ids(b.svg).includes(id))).toEqual([]);
      const clipId = (a.svg.querySelector('clipPath') as Element).id;
      expect(a.byId('spot').getAttribute('clip-path')).toBe(`url(#${clipId})`);
      expect(a.byId('copy').getAttribute('href')).toBe(`#${a.byId('spot').id}`);
    });

    it('destroy() empties the host', () => {
      const { host, engine } = mount();
      engine.destroy();
      expect(host.children.length).toBe(0);
      expect(() => engine.destroy()).not.toThrow();
    });
  });

  describe('colors', () => {
    it('starts from the manifest defaults, with derived shades', () => {
      const { svg } = mount();
      expect(svg.style.getPropertyValue('--pk-body')).toBe('#88ccaa');
      expect(svg.style.getPropertyValue('--pk-body-dark')).toBe(shade('#88ccaa', 'dark'));
      expect(svg.style.getPropertyValue('--pk-body-light')).toBe(shade('#88ccaa', 'light'));
      expect(svg.style.getPropertyValue('--pk-body-ink')).toBe(shade('#88ccaa', 'ink'));
    });

    it('binds every slot element to its variable, keeping the file color as fallback', () => {
      const { byId } = mount();
      expect(byId('body').style.getPropertyValue('fill')).toBe('var(--pk-body, #88ccaa)');
      expect(byId('body').style.getPropertyValue('stroke')).toBe('var(--pk-body-dark, #559977)');
      expect(byId('spot').style.getPropertyValue('fill')).toBe('var(--pk-body-light, #ffffff)');
    });

    it('overrides colors written as inline styles (Inkscape) and keeps them as fallback', () => {
      const inkscape = SVG.replace('fill="#88ccaa" stroke="#559977"', 'style="fill:#88ccaa;stroke:#559977;stroke-width:4"');
      const { byId } = mount({}, { manifest: MANIFEST, svg: inkscape });
      expect(byId('body').style.getPropertyValue('fill')).toBe('var(--pk-body, #88ccaa)');
      expect(byId('body').style.getPropertyValue('stroke')).toBe('var(--pk-body-dark, #559977)');
      expect(byId('body').style.getPropertyValue('stroke-width')).toBe('4');
    });

    it('applies the configured palette and normalizes it', () => {
      const { engine, svg } = mount();
      engine.setConfig({ id: 'blob', colors: { body: '#FFAA00' }, variants: {} });
      expect(svg.style.getPropertyValue('--pk-body')).toBe('#ffaa00');
      expect(svg.style.getPropertyValue('--pk-body-dark')).toBe(shade('#ffaa00', 'dark'));
    });

    it('ignores invalid colors and unknown slots', () => {
      const { engine, svg } = mount();
      engine.setConfig({ id: 'blob', colors: { body: 'url(https://example.com)', nose: '#ff0000' }, variants: {} });
      expect(svg.style.getPropertyValue('--pk-body')).toBe('#88ccaa');
      expect(svg.style.getPropertyValue('--pk-nose')).toBe('');
    });
  });

  describe('variants', () => {
    const shown = (m: ReturnType<typeof mount>) => ['none', 'cap', 'bow'].filter((v) => !isHidden(m.byId(`hat-${v}`)));

    it('shows exactly the default option of each group', () => {
      expect(shown(mount())).toEqual(['none']);
    });

    it('switches to the configured option', () => {
      const m = mount();
      m.engine.setConfig({ id: 'blob', colors: {}, variants: { hat: 'cap' } });
      expect(shown(m)).toEqual(['cap']);
      expect(m.byId('hat-cap').hasAttribute('display')).toBe(false);
      m.engine.setConfig({ id: 'blob', colors: {}, variants: { hat: 'bow' } });
      expect(shown(m)).toEqual(['bow']);
    });

    it('falls back to the default for an unknown option', () => {
      const m = mount();
      m.engine.setConfig({ id: 'blob', colors: {}, variants: { hat: 'crown', shoes: 'red' } });
      expect(shown(m)).toEqual(['none']);
    });
  });

  describe('states', () => {
    it('starts idle', () => {
      const { svg, byId } = mount();
      expect(svg.getAttribute('data-pk-current-state')).toBe('idle');
      expect(isHidden(byId('open-eyes'))).toBe(false);
      expect(isHidden(byId('closed-eyes'))).toBe(true);
      expect(isHidden(byId('laptop'))).toBe(true);
      expect(isHidden(byId('sparkle'))).toBe(true);
    });

    it('shows only the elements of the current state', () => {
      const { engine, svg, byId } = mount();
      const visible = () => ['open-eyes', 'closed-eyes', 'laptop', 'sparkle'].filter((id) => !isHidden(byId(id)));

      engine.setState('focus');
      expect(svg.getAttribute('data-pk-current-state')).toBe('focus');
      expect(visible()).toEqual(['open-eyes', 'laptop']);

      engine.setState('break');
      expect(visible()).toEqual(['closed-eyes']);
      expect(byId('closed-eyes').hasAttribute('display')).toBe(false);

      engine.setState('done');
      expect(visible()).toEqual(['open-eyes', 'sparkle']);

      engine.setState('idle');
      expect(visible()).toEqual(['open-eyes']);
    });

    it('treats an unknown state as idle', () => {
      const { engine, svg } = mount();
      engine.setState('party' as never);
      expect(svg.getAttribute('data-pk-current-state')).toBe('idle');
    });
  });

  describe('motion hooks', () => {
    it('passes origin, speed and phase to the stylesheet', () => {
      const { svg } = mount();
      const el = svg.querySelector('[data-pk-anim="breathe"]') as SVGElement;
      expect(el.style.getPropertyValue('transform-box')).toBe('view-box');
      expect(el.style.getPropertyValue('transform-origin')).toBe('100px 180px');
      expect(el.style.getPropertyValue('--pk-speed')).toBe('2');
      expect(el.style.getPropertyValue('--pk-phase')).toBe('0.25');
    });

    it('marks the root so loops run only with full motion', () => {
      const full = mount();
      const reduced = mount({ reducedMotion: true });
      expect(full.svg.getAttribute('data-pk-motion')).toBe('full');
      expect(reduced.svg.getAttribute('data-pk-motion')).toBe('reduced');
      const css = document.querySelector('style[data-pk-engine]')?.textContent ?? '';
      const animated = css.split('\n').filter((rule) => !rule.startsWith('@keyframes') && /animation/.test(rule));
      expect(animated.length).toBeGreaterThan(0);
      for (const rule of animated) expect(rule).toContain('[data-pk-motion="full"]');
    });
  });

  describe('eyes', () => {
    it('move toward the pointer and stay within data-pk-eye-range', () => {
      const { byId } = mount();
      point('pointermove', 2000, 100);
      run(1000);
      const left = offsetOf(byId('pupil-l'));
      const right = offsetOf(byId('pupil-r'));
      expect(left.x).toBeCloseTo(4, 1);
      expect(left.y).toBeCloseTo(0, 1);
      expect(right.x).toBeCloseTo(6, 1);

      point('pointermove', 120, 4000);
      run(1000);
      expect(offsetOf(byId('pupil-r')).y).toBeCloseTo(2, 1);
      expect(Math.abs(offsetOf(byId('pupil-r')).x)).toBeLessThan(0.1);
      expect(offsetOf(byId('pupil-l')).y).toBeGreaterThan(3.9);

      for (const [x, y] of [
        [-5000, -5000],
        [80, 100],
        [81, 99],
        [5000, 5000],
        [100, -9999],
      ]) {
        point('pointermove', x, y);
        run(600);
        const l = offsetOf(byId('pupil-l'));
        const r = offsetOf(byId('pupil-r'));
        expect(Math.hypot(l.x, l.y)).toBeLessThanOrEqual(4.01);
        expect((r.x / 6) ** 2 + (r.y / 2) ** 2).toBeLessThanOrEqual(1.01);
      }
    });

    it('ease instead of jumping', () => {
      const { byId } = mount();
      point('pointermove', 2000, 100);
      run(32);
      const early = offsetOf(byId('pupil-l')).x;
      expect(early).toBeGreaterThan(0);
      expect(early).toBeLessThan(3);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeCloseTo(4, 1);
    });

    it('look in opposite directions when the pointer is between them', () => {
      const { byId } = mount();
      point('pointermove', 100, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeGreaterThan(0);
      expect(offsetOf(byId('pupil-r')).x).toBeLessThan(0);
    });

    it('recentre after a few idle seconds', () => {
      const { byId } = mount();
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeGreaterThan(3);
      run(4000);
      run(1500);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      expect(byId('pupil-l').style.getPropertyValue('transform')).toBe('');
    });

    it('recentre when the pointer leaves the window', () => {
      const { byId } = mount();
      point('pointermove', 2000, 100);
      run(1000);
      document.documentElement.dispatchEvent(new Event('pointerleave'));
      run(1500);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
    });

    it('follow the last touch, then drift back sooner', () => {
      const { byId } = mount();
      point('pointerdown', 2000, 100, 'touch');
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeCloseTo(4, 1);
      run(2500);
      run(1500);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
    });

    it('stay centred when the character is not interactive', () => {
      const { engine, byId } = mount({ interactive: false });
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      engine.setOptions({ interactive: true });
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeCloseTo(4, 1);
      engine.setOptions({ interactive: false });
      run(1500);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
    });

    it('stay centred without a way to map the pointer (default mapper, no layout)', () => {
      const { byId } = mount({ mapper: undefined });
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
    });

    it('work on the real cat', () => {
      const { svg } = mount({}, getCharacter('cat'));
      point('pointermove', 5000, 94);
      run(1000);
      const pupils = Array.from(svg.querySelectorAll('[data-pk-pupil]'));
      expect(pupils.length).toBe(2);
      for (const pupil of pupils) {
        const range = parseEyeRange((pupil.closest('[data-pk-eye]') as Element).getAttribute('data-pk-eye-range'));
        expect(offsetOf(pupil).x).toBeCloseTo(range?.rx ?? NaN, 1);
      }
    });
  });

  describe('shared pointer tracking', () => {
    it('uses one passive listener for every engine on the page and releases it', () => {
      const add = vi.spyOn(window, 'addEventListener');
      const remove = vi.spyOn(window, 'removeEventListener');
      const a = mount();
      const b = mount();
      mount();
      const moves = add.mock.calls.filter(([type]) => type === 'pointermove');
      expect(moves.length).toBe(1);
      expect(moves[0][2]).toMatchObject({ passive: true });
      expect(activeEngineCount()).toBe(3);

      a.engine.destroy();
      b.engine.destroy();
      expect(remove.mock.calls.filter(([type]) => type === 'pointermove').length).toBe(0);
      for (const engine of engines.splice(0)) engine.destroy();
      expect(remove.mock.calls.filter(([type]) => type === 'pointermove').length).toBe(1);
      expect(activeEngineCount()).toBe(0);
    });

    it('asks for at most one animation frame per pointer burst', () => {
      mount();
      mount();
      const raf = vi.spyOn(window, 'requestAnimationFrame');
      for (let i = 0; i < 25; i += 1) point('pointermove', 500 + i, 100);
      expect(raf).toHaveBeenCalledTimes(1);
    });

    it('stops asking for frames once the eyes have settled', () => {
      mount();
      point('pointermove', 2000, 100);
      run(2000);
      const raf = vi.spyOn(window, 'requestAnimationFrame');
      run(1000);
      expect(raf).not.toHaveBeenCalled();
    });

    it('pauses while the document is hidden', () => {
      const { byId } = mount();
      setHidden(true);
      const raf = vi.spyOn(window, 'requestAnimationFrame');
      point('pointermove', 2000, 100);
      run(1000);
      expect(raf).not.toHaveBeenCalled();
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      setHidden(false);
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeCloseTo(4, 1);
    });

    it('a destroyed engine no longer reacts', () => {
      const { engine, byId } = mount();
      const pupil = byId('pupil-l');
      engine.destroy();
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(pupil)).toEqual({ x: 0, y: 0 });
    });
  });

  describe('a still picture (thumbnail)', () => {
    it('runs no loop, no blink timer and no pointer tracking, whatever the motion preference', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const timeouts = vi.spyOn(window, 'setTimeout');
      const before = activeEngineCount();
      const { engine, svg, byId } = mount({ still: true });
      expect(svg.getAttribute('data-pk-motion')).toBe('reduced');
      expect(activeEngineCount()).toBe(before);
      expect(timeouts).not.toHaveBeenCalled();

      point('pointermove', 2000, 100);
      run(7000);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      expect(svg.classList.contains('pk-blink')).toBe(false);

      // The motion preference changing (the page observer of a live view) does not wake it up.
      engine.setOptions({ reducedMotion: false });
      expect(svg.getAttribute('data-pk-motion')).toBe('reduced');
      expect(activeEngineCount()).toBe(before);
      run(7000);
      expect(svg.classList.contains('pk-blink')).toBe(false);
    });

    it('still shows colours, variants and states', () => {
      const { engine, svg, byId } = mount({ still: true });
      engine.setConfig({ id: 'blob', colors: { body: '#123456' }, variants: { hat: 'cap' } });
      engine.setState('break');
      expect(svg.style.getPropertyValue('--pk-body')).toBe('#123456');
      expect(isHidden(byId('hat-cap'))).toBe(false);
      expect(isHidden(byId('closed-eyes'))).toBe(false);
    });

    it('can be brought to life and put back to rest', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const before = activeEngineCount();
      const { engine, svg, byId } = mount({ still: true });
      engine.setOptions({ still: false });
      expect(svg.getAttribute('data-pk-motion')).toBe('full');
      expect(activeEngineCount()).toBe(before + 1);
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeGreaterThan(3);

      engine.setOptions({ still: true });
      expect(svg.getAttribute('data-pk-motion')).toBe('reduced');
      expect(activeEngineCount()).toBe(before);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      engine.destroy();
      expect(activeEngineCount()).toBe(before);
    });
  });

  describe('gradients', () => {
    const GRADIENT_SVG = SVG.replace(
      '<defs>',
      '<defs><linearGradient id="shade"><stop id="s0" offset="0" stop-color="#88ccaa" data-pk-fill="body"/>' +
        '<stop id="s1" offset="1" style="stop-color:#559977" data-pk-fill="body-dark"/>' +
        '<stop id="s2" offset="1" stop-color="#ffffff"/></linearGradient>',
    ).replace('<circle id="spot" ', '<circle id="shaded" cx="100" cy="100" r="20" fill="url(#shade)"/><circle id="spot" ');

    it('a stop follows its slot through stop-color, with the file colour as fallback', () => {
      const { byId } = mount({}, { manifest: MANIFEST, svg: GRADIENT_SVG });
      expect(byId('s0').style.getPropertyValue('stop-color')).toBe('var(--pk-body, #88ccaa)');
      expect(byId('s1').style.getPropertyValue('stop-color')).toBe('var(--pk-body-dark, #559977)');
      expect(byId('s0').style.getPropertyValue('fill')).toBe('');
      expect(byId('s2').style.getPropertyValue('stop-color')).toBe('');
    });

    it('the shape keeps pointing at the gradient, under its per-instance id', () => {
      const { byId } = mount({}, { manifest: MANIFEST, svg: GRADIENT_SVG });
      const gradient = byId('shade');
      expect(byId('shaded').getAttribute('fill')).toBe(`url(#${gradient.id})`);
    });
  });

  describe('blink', () => {
    it('blinks at a random interval between 2.5 and 6 seconds', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const early = mount();
      run(2400);
      expect(early.svg.classList.contains('pk-blink')).toBe(false);
      run(150);
      expect(early.svg.classList.contains('pk-blink')).toBe(true);
      run(400);
      expect(early.svg.classList.contains('pk-blink')).toBe(false);

      vi.spyOn(Math, 'random').mockReturnValue(0.999999);
      const late = mount();
      run(5900);
      expect(late.svg.classList.contains('pk-blink')).toBe(false);
      run(150);
      expect(late.svg.classList.contains('pk-blink')).toBe(true);
    });

    it('keeps blinking', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const { svg } = mount();
      let blinks = 0;
      let was = false;
      for (let t = 0; t < 10000; t += 50) {
        run(50);
        const now = svg.classList.contains('pk-blink');
        if (now && !was) blinks += 1;
        was = now;
      }
      expect(blinks).toBe(4);
    });

    it('does not blink while the document is hidden', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const { svg } = mount();
      setHidden(true);
      run(2600);
      expect(svg.classList.contains('pk-blink')).toBe(false);
    });
  });

  describe('reduced motion', () => {
    it('keeps pupils centred and never blinks, but colors, variants and states still work', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const { engine, svg, byId } = mount({ reducedMotion: true });
      point('pointermove', 2000, 100);
      run(7000);
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      expect(svg.classList.contains('pk-blink')).toBe(false);
      expect(svg.getAttribute('data-pk-motion')).toBe('reduced');

      engine.setConfig({ id: 'blob', colors: { body: '#123456' }, variants: { hat: 'cap' } });
      engine.setState('break');
      expect(svg.style.getPropertyValue('--pk-body')).toBe('#123456');
      expect(isHidden(byId('hat-cap'))).toBe(false);
      expect(isHidden(byId('closed-eyes'))).toBe(false);
    });

    it('snaps the pupils back when it is switched on, and resumes when switched off', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const { engine, svg, byId } = mount();
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeGreaterThan(3);

      engine.setOptions({ reducedMotion: true });
      expect(offsetOf(byId('pupil-l'))).toEqual({ x: 0, y: 0 });
      expect(svg.getAttribute('data-pk-motion')).toBe('reduced');
      run(7000);
      expect(svg.classList.contains('pk-blink')).toBe(false);

      engine.setOptions({ reducedMotion: false });
      expect(svg.getAttribute('data-pk-motion')).toBe('full');
      point('pointermove', 2000, 100);
      run(1000);
      expect(offsetOf(byId('pupil-l')).x).toBeCloseTo(4, 1);
      run(1700);
      expect(svg.classList.contains('pk-blink')).toBe(true);
    });
  });
});
