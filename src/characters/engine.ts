// PKC v1 engine: themes and animates any conforming character SVG with no per-character code.
// The format is specified in docs/character-format.md; validate.ts checks files against it.
import type { CharacterConfig, CharacterManifest, CharacterState } from '@/types';
import type { CharacterAsset } from './registry';
import { normalizeHex, paletteVars, slotVar } from './palette';

// ---------------------------------------------------------------------------
// Format constants (shared with validate.ts)
// ---------------------------------------------------------------------------

export const PKC_VERSION = 1;
export const PKC_VIEWBOX = '0 0 200 200';
export const PKC_MAX_BYTES = 60 * 1024;
/**
 * At most this many elements drawn, counting every copy a `<use>` makes (copies of copies too) and
 * every clip or mask a `clip-path` / `mask` reference draws. A few kilobytes of nested `<use>`
 * could otherwise ask for millions of shapes and freeze the page on every load. The bundled
 * characters draw under 200.
 */
export const PKC_MAX_DRAWN_ELEMENTS = 2000;
export const PKC_STATES: readonly CharacterState[] = ['idle', 'focus', 'break', 'done'];
export const PKC_ANIMS = ['breathe', 'sway', 'bob', 'wag', 'float', 'wiggle'] as const;
export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Elements a character may contain. Everything else is removed before the SVG touches the page. */
export const PKC_ALLOWED_ELEMENTS: ReadonlySet<string> = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'use',
  'symbol',
  'title',
  'desc',
]);

/** Pupil travel (viewBox units) when an eye has no `data-pk-eye-range`. */
export const DEFAULT_EYE_RANGE = 4;
/** Pointer distance (viewBox units) at which a pupil reaches the edge of its range. */
const EYE_REACH = 90;
/** Time constant of the pupil easing, in ms. */
const EYE_EASE_MS = 110;
/** The eyes drift back to the centre after this long without pointer movement. */
const IDLE_MS = 4000;
const IDLE_TOUCH_MS = 2500;
const BLINK_MIN_MS = 2500;
const BLINK_MAX_MS = 6000;
const BLINK_MS = 200;

export interface Point {
  x: number;
  y: number;
}

/** Converts a pointer position (client pixels) to the SVG's viewBox coordinates. */
export type PointerMapper = (svg: SVGSVGElement, clientX: number, clientY: number) => Point | null;

export interface EngineOptions {
  /** Eyes follow the pointer. */
  interactive: boolean;
  /** No loops, no blink, pupils stay centred. Colors, variants and states still apply. */
  reducedMotion: boolean;
  /**
   * A still picture (a thumbnail in a picker): like `reducedMotion`, but a property of this one
   * view, whatever the motion preference says. A still character also stays out of the shared
   * pointer loop and has no blink timer, so a page can show dozens of them for free.
   */
  still?: boolean;
  /** Pointer → viewBox mapping. Defaults to `getScreenCTM()`; injectable for tests. */
  mapper?: PointerMapper;
}

// ---------------------------------------------------------------------------
// Sanitizer
// ---------------------------------------------------------------------------

/**
 * The only CSS functions a character may use, in any attribute: colours, `var()` for the slot
 * variables, `calc()`, references inside the file and transforms. Everything else is refused,
 * which is what keeps out the functions that fetch (`image-set()`, `image()`, `cross-fade()`,
 * `element()`, `src()`, vendor-prefixed twins and whatever CSS adds next).
 */
export const PKC_ALLOWED_FUNCTIONS: ReadonlySet<string> = new Set([
  'var', 'rgb', 'rgba', 'hsl', 'hsla', 'calc', 'url',
  'translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley', 'rotate',
  'skew', 'skewx', 'skewy', 'matrix',
]);

/** True for attributes that could run code or fetch something: they never reach the page. */
export function isUnsafeAttribute(name: string, value: string): boolean {
  const n = name.toLowerCase();
  if (n.startsWith('on')) return true;
  if (n === 'xml:base') return true;
  const local = n.includes(':') ? n.slice(n.indexOf(':') + 1) : n;
  if (local === 'href' || local === 'src') return !value.trim().startsWith('#');
  const v = value.toLowerCase();
  if (n === 'style') {
    // No escapes and no strings (a quoted URL needs no url()), and no custom properties of its
    // own: a value hidden in `--x` and used through `var(--x)` would dodge every check below.
    if (v.includes('\\') || v.includes('"') || v.includes("'")) return true;
    if (/(^|;)\s*--/.test(v)) return true;
  }
  const compact = v.replace(/\s+/g, '');
  if (compact.includes('javascript:') || compact.includes('vbscript:') || compact.includes('data:')) return true;
  if (compact.includes('@import') || compact.includes('expression(')) return true;
  for (const match of compact.matchAll(/([a-z0-9_-]*)\(/g)) {
    if (!PKC_ALLOWED_FUNCTIONS.has(match[1])) return true;
  }
  for (const match of compact.matchAll(/url\((['"]?)([^)]*)/g)) {
    if (!match[2].startsWith('#')) return true;
  }
  return false;
}

/** True when the element is part of the PKC allow-list. */
export function isAllowedElement(el: Element): boolean {
  return el.namespaceURI === SVG_NS && PKC_ALLOWED_ELEMENTS.has(el.localName);
}

/** Parses SVG text. Returns `null` for anything that is not a well-formed document with an `<svg>` root. */
export function parseSvg(svgText: string): SVGSVGElement | null {
  if (typeof DOMParser === 'undefined') return null;
  let parsed: Document;
  try {
    parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  } catch {
    return null;
  }
  const root = parsed.documentElement;
  if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS) return null;
  if (parsed.getElementsByTagName('parsererror').length > 0) return null;
  return root as unknown as SVGSVGElement;
}

/**
 * Parses and cleans untrusted SVG text. Scripts, foreignObject, embedded media, `<style>`, SMIL
 * animation and every other element outside the allow-list are dropped, together with event
 * handlers, external references and `url()` values that do not point inside the file.
 * Returns `null` when the text is not an SVG.
 */
export function sanitizeSvg(svgText: string): SVGSVGElement | null {
  const root = parseSvg(svgText);
  if (!root) return null;
  // Comments, processing instructions (`<?xml-stylesheet …?>`) and CDATA sections carry nothing a
  // character needs: they go, so the cleaned text (stored for an added character) is only shapes.
  const doc = root.ownerDocument;
  if (typeof doc.createNodeIterator === 'function') {
    // NodeFilter.SHOW_CDATA_SECTION | SHOW_PROCESSING_INSTRUCTION | SHOW_COMMENT
    const iterator = doc.createNodeIterator(root, 0x8 | 0x40 | 0x80);
    const junk: Node[] = [];
    for (let node = iterator.nextNode(); node; node = iterator.nextNode()) junk.push(node);
    for (const node of junk) node.parentNode?.removeChild(node);
  }
  const all = [root as Element, ...Array.from(root.querySelectorAll('*'))];
  for (const el of all) {
    if (el !== root && !isAllowedElement(el)) {
      el.remove();
      continue;
    }
    if (el !== root && el.localName === 'svg') {
      // Nested viewports are not part of the format.
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      if (isUnsafeAttribute(attr.name, attr.value)) el.removeAttributeNode(attr);
    }
  }
  return root;
}

/** Sanitized artwork by source text: parsing and cleaning happen once per character, not per view. */
const cleanCache = new Map<string, SVGSVGElement | null>();
const CLEAN_CACHE_MAX = 64;

/**
 * `sanitizeSvg`, remembered. The returned tree is shared: callers must clone it
 * (`document.importNode(tree, true)`) and never change it.
 */
export function sanitizedTemplate(svgText: string): SVGSVGElement | null {
  const known = cleanCache.get(svgText);
  if (known !== undefined) return known;
  const clean = sanitizeSvg(svgText);
  if (cleanCache.size >= CLEAN_CACHE_MAX) cleanCache.clear();
  cleanCache.set(svgText, clean);
  return clean;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/**
 * Where a pupil should sit, relative to its rest position, to look at `pointer`.
 * The result always lies inside the ellipse `rx` × `ry`.
 */
export function pupilOffset(centre: Point, pointer: Point, rx: number, ry: number): Point {
  const dx = pointer.x - centre.x;
  const dy = pointer.y - centre.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return { x: 0, y: 0 };
  const reach = Math.min(1, dist / EYE_REACH);
  return { x: (dx / dist) * rx * reach, y: (dy / dist) * ry * reach };
}

/** Parses `data-pk-eye-range`: one number (circle) or two (horizontal vertical). */
export function parseEyeRange(value: string | null): { rx: number; ry: number } | null {
  if (value === null) return { rx: DEFAULT_EYE_RANGE, ry: DEFAULT_EYE_RANGE };
  const parts = value.trim().split(/[\s,]+/).map(Number);
  if (parts.length < 1 || parts.length > 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return { rx: parts[0], ry: parts[1] ?? parts[0] };
}

/** Parses `data-pk-origin`: "x y" in viewBox units. */
export function parseOrigin(value: string | null): Point | null {
  if (value === null) return null;
  const parts = value.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return null;
  return { x: parts[0], y: parts[1] };
}

/** The default mapper: inverse of the SVG's screen matrix. */
export const screenMapper: PointerMapper = (svg, clientX, clientY) => {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (!ctm) return null;
  const det = ctm.a * ctm.d - ctm.b * ctm.c;
  if (!det) return null;
  const dx = clientX - ctm.e;
  const dy = clientY - ctm.f;
  return { x: (ctm.d * dx - ctm.c * dy) / det, y: (ctm.a * dy - ctm.b * dx) / det };
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Stylesheet (one per document)
// ---------------------------------------------------------------------------

const M = 'svg.pk-root[data-pk-motion="full"]';
const loop = (anim: string, name: string, seconds: number) =>
  `${M} [data-pk-anim="${anim}"]{--pk-dur:calc(${seconds}s*var(--pk-tempo)/var(--pk-speed,1));` +
  `animation:pk-${name} var(--pk-dur) ease-in-out calc(var(--pk-dur)*var(--pk-phase,0)*-1) infinite}`;

export const ENGINE_CSS = [
  'svg.pk-root{display:block;width:100%;height:100%;overflow:visible;transform-origin:50% 100%;--pk-tempo:1;' +
    'pointer-events:none;-webkit-user-select:none;user-select:none}',
  'svg.pk-root[data-pk-current-state="focus"]{--pk-tempo:.85}',
  'svg.pk-root[data-pk-current-state="break"]{--pk-tempo:1.6}',
  'svg.pk-root[data-pk-current-state="done"]{--pk-tempo:.6}',
  'svg.pk-root [data-pk-anim]{transform-box:fill-box;transform-origin:50% 100%}',
  'svg.pk-root [data-pk-blink]{transform-box:fill-box;transform-origin:50% 50%}',
  loop('breathe', 'breathe', 4),
  loop('sway', 'sway', 5),
  loop('bob', 'bob', 3.6),
  loop('wag', 'wag', 2.2),
  loop('float', 'float', 3),
  loop('wiggle', 'wiggle', 2.4),
  // Focus: a small "working" nod and quick typing taps instead of the lazy defaults.
  `${M}[data-pk-current-state="focus"] [data-pk-anim="bob"]{--pk-dur:calc(1.2s/var(--pk-speed,1));animation-name:pk-work}`,
  `${M}[data-pk-current-state="focus"] [data-pk-anim="wiggle"]{--pk-dur:calc(.46s/var(--pk-speed,1));animation-name:pk-type}`,
  // Done: one happy hop of the whole character.
  `${M}[data-pk-current-state="done"]{animation:pk-hop .9s cubic-bezier(.3,.7,.3,1) 1}`,
  `${M}.pk-blink [data-pk-blink]{animation:pk-blink ${BLINK_MS}ms ease-in-out 1}`,
  '@keyframes pk-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.012,1.028)}}',
  '@keyframes pk-sway{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg)}}',
  '@keyframes pk-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.5px)}}',
  '@keyframes pk-work{0%,100%{transform:translateY(0)}50%{transform:translateY(1.6px)}}',
  '@keyframes pk-wag{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}',
  '@keyframes pk-float{0%,100%{transform:translateY(0);opacity:1}50%{transform:translateY(-5px);opacity:.65}}',
  '@keyframes pk-wiggle{0%,55%,100%{transform:rotate(0)}66%{transform:rotate(-6deg)}78%{transform:rotate(5deg)}90%{transform:rotate(-3deg)}}',
  '@keyframes pk-type{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}',
  '@keyframes pk-hop{0%,100%{transform:translateY(0) scale(1,1)}18%{transform:translateY(0) scale(1.05,.93)}' +
    '50%{transform:translateY(-5%) scale(.97,1.04)}82%{transform:translateY(0) scale(1.04,.95)}}',
  '@keyframes pk-blink{0%,100%{transform:scaleY(1)}40%,60%{transform:scaleY(.12)}}',
].join('\n');

function ensureStyles(doc: Document): void {
  if (doc.querySelector('style[data-pk-engine]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-pk-engine', String(PKC_VERSION));
  style.textContent = ENGINE_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

// ---------------------------------------------------------------------------
// Shared pointer hub: one set of listeners and one rAF loop per window
// ---------------------------------------------------------------------------

interface Hub {
  engines: Set<CharacterEngine>;
  pointer: Point | null;
  schedule(): void;
  dispose(): void;
}

const hubs = new WeakMap<Window, Hub>();

function createHub(win: Window): Hub {
  const doc = win.document;
  const engines = new Set<CharacterEngine>();
  let raf = 0;
  let idle = 0;
  let last = 0;

  const hub: Hub = {
    engines,
    pointer: null,
    schedule() {
      if (raf || doc.hidden) return;
      raf = win.requestAnimationFrame(frame);
    },
    dispose() {
      if (raf) win.cancelAnimationFrame(raf);
      win.clearTimeout(idle);
      raf = 0;
      win.removeEventListener('pointermove', onPointer);
      win.removeEventListener('pointerdown', onPointer);
      win.removeEventListener('blur', release);
      doc.documentElement.removeEventListener('pointerleave', release);
      doc.removeEventListener('visibilitychange', onVisibility);
    },
  };

  function frame(now: number): void {
    raf = 0;
    const dt = last ? Math.min(100, Math.max(1, now - last)) : 16;
    last = now;
    let moving = false;
    for (const engine of engines) moving = engine.frame(hub.pointer, dt) || moving;
    if (moving) hub.schedule();
    else last = 0;
  }

  function release(): void {
    win.clearTimeout(idle);
    if (!hub.pointer) return;
    hub.pointer = null;
    hub.schedule();
  }

  function onPointer(event: Event): void {
    const e = event as PointerEvent;
    hub.pointer = { x: e.clientX, y: e.clientY };
    win.clearTimeout(idle);
    idle = win.setTimeout(release, e.pointerType === 'touch' ? IDLE_TOUCH_MS : IDLE_MS);
    hub.schedule();
  }

  function onVisibility(): void {
    if (doc.hidden) {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      win.clearTimeout(idle);
      hub.pointer = null;
    } else {
      hub.schedule();
    }
  }

  win.addEventListener('pointermove', onPointer, { passive: true });
  win.addEventListener('pointerdown', onPointer, { passive: true });
  win.addEventListener('blur', release);
  doc.documentElement.addEventListener('pointerleave', release);
  doc.addEventListener('visibilitychange', onVisibility);
  return hub;
}

function joinHub(win: Window, engine: CharacterEngine): Hub {
  let hub = hubs.get(win);
  if (!hub) {
    hub = createHub(win);
    hubs.set(win, hub);
  }
  hub.engines.add(engine);
  return hub;
}

function leaveHub(win: Window, engine: CharacterEngine): void {
  const hub = hubs.get(win);
  if (!hub) return;
  hub.engines.delete(engine);
  if (hub.engines.size === 0) {
    hub.dispose();
    hubs.delete(win);
  }
}

/** Number of engines sharing the pointer listeners of a window (for tests and diagnostics). */
export function activeEngineCount(win: Window = window): number {
  return hubs.get(win)?.engines.size ?? 0;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

interface Eye {
  pupils: SVGGraphicsElement[];
  rx: number;
  ry: number;
  /** Current pupil offset. */
  x: number;
  y: number;
  /** Rest position of the pupil in viewBox units; measured lazily. */
  centre: Point | null;
}

interface Toggle {
  el: SVGElement;
  states: string[] | null;
  group: string | null;
  variant: string | null;
}

/** The CSS properties a colour slot can drive. */
export type PaintProperty = 'fill' | 'stroke' | 'stop-color';

let instances = 0;

function prefixIds(root: SVGSVGElement, prefix: string): void {
  root.removeAttribute('id');
  const renamed = new Map<string, string>();
  for (const el of Array.from(root.querySelectorAll('[id]'))) {
    const id = el.getAttribute('id') ?? '';
    renamed.set(id, prefix + id);
    el.setAttribute('id', prefix + id);
  }
  if (renamed.size === 0) return;
  const rename = (id: string) => renamed.get(id) ?? id;
  for (const el of [root as Element, ...Array.from(root.querySelectorAll('*'))]) {
    for (const attr of Array.from(el.attributes)) {
      const local = attr.name.includes(':') ? attr.name.slice(attr.name.indexOf(':') + 1) : attr.name;
      if (local === 'href' && attr.value.startsWith('#')) {
        attr.value = `#${rename(attr.value.slice(1))}`;
      } else if (attr.value.includes('url(')) {
        attr.value = attr.value.replace(/url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g, (_m, _q, id: string) => `url(#${rename(id)})`);
      }
    }
  }
}

/** Rest position of a pupil from its attributes, for environments without layout (and hidden eyes). */
function attributeCentre(el: Element): Point | null {
  const num = (name: string) => {
    const raw = el.getAttribute(name);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const cx = num('cx');
  const cy = num('cy');
  if (cx !== null && cy !== null) return { x: cx, y: cy };
  const x = num('x');
  const y = num('y');
  if (x !== null && y !== null) return { x: x + (num('width') ?? 0) / 2, y: y + (num('height') ?? 0) / 2 };
  const child = el.querySelector('circle, ellipse, rect');
  return child ? attributeCentre(child) : null;
}

export class CharacterEngine {
  private readonly host: HTMLElement;
  private readonly win: Window | null;
  private readonly manifest: CharacterManifest;
  private readonly svg: SVGSVGElement | null = null;
  private readonly eyes: Eye[] = [];
  private readonly toggles: Toggle[] = [];
  /** Variant group → options that exist in the artwork. */
  private readonly groups = new Map<string, string[]>();
  private readonly selected = new Map<string, string>();
  private hub: Hub | null = null;
  private state: CharacterState = 'idle';
  private interactive: boolean;
  private reducedMotion: boolean;
  private still: boolean;
  private mapper: PointerMapper;
  private blinkTimer = 0;
  private blinkEndTimer = 0;
  private destroyed = false;

  constructor(host: HTMLElement, asset: CharacterAsset, options: EngineOptions) {
    this.host = host;
    this.manifest = asset.manifest;
    this.interactive = options.interactive;
    this.reducedMotion = options.reducedMotion;
    this.still = options.still ?? false;
    this.mapper = options.mapper ?? screenMapper;
    const doc = host.ownerDocument;
    this.win = doc.defaultView;

    const clean = sanitizedTemplate(asset.svg);
    if (!clean || !this.win) {
      host.replaceChildren();
      return;
    }
    const svg = doc.importNode(clean, true) as unknown as SVGSVGElement;
    this.svg = svg;
    this.prepare(svg);
    ensureStyles(doc);
    this.applyColors({});
    this.applyVariants({});
    this.setState('idle');
    this.applyMotion();
    host.replaceChildren(svg);
    this.syncHub();
    this.scheduleBlink();
  }

  /** Nothing moves: by preference (reduced motion) or because this view is a still picture. */
  private get motionOff(): boolean {
    return this.reducedMotion || this.still;
  }

  /** A still character has no business in the shared pointer loop. */
  private syncHub(): void {
    if (!this.win || !this.svg || this.destroyed) return;
    if (this.still && this.hub) {
      leaveHub(this.win, this);
      this.hub = null;
    } else if (!this.still && !this.hub) {
      this.hub = joinHub(this.win, this);
    }
  }

  /** Apply colors and shape variants. Unknown or invalid entries fall back to the manifest defaults. */
  setConfig(config: CharacterConfig): void {
    if (!this.svg) return;
    this.applyColors(config.colors ?? {});
    this.applyVariants(config.variants ?? {});
    this.refreshVisibility();
  }

  /** Show the pose of a state: props and expressions tagged with `data-pk-state`, and the matching tempo. */
  setState(state: CharacterState): void {
    if (!this.svg) return;
    this.state = PKC_STATES.includes(state) ? state : 'idle';
    this.svg.setAttribute('data-pk-current-state', this.state);
    this.refreshVisibility();
  }

  setOptions(options: Partial<EngineOptions>): void {
    if (options.interactive !== undefined) this.interactive = options.interactive;
    if (options.reducedMotion !== undefined) this.reducedMotion = options.reducedMotion;
    if (options.still !== undefined) this.still = options.still;
    if (options.mapper !== undefined) this.mapper = options.mapper;
    if (!this.svg) return;
    this.syncHub();
    this.applyMotion();
    this.scheduleBlink();
    this.hub?.schedule();
  }

  /** Remove the character from the host and release every listener and timer. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.win) {
      this.win.clearTimeout(this.blinkTimer);
      this.win.clearTimeout(this.blinkEndTimer);
      if (this.hub) leaveHub(this.win, this);
      this.hub = null;
    }
    if (this.svg && this.svg.parentNode === this.host) this.host.replaceChildren();
  }

  /**
   * One step of the pupil easing; called by the shared pointer loop.
   * `pointer` is in client pixels, or `null` when the eyes should rest. Returns true while still moving.
   * @internal
   */
  frame(pointer: Point | null, dt: number): boolean {
    const svg = this.svg;
    if (!svg || this.destroyed || this.eyes.length === 0) return false;
    if (this.motionOff) {
      for (const eye of this.eyes) this.place(eye, 0, 0);
      return false;
    }
    const target = pointer && this.interactive ? this.mapper(svg, pointer.x, pointer.y) : null;
    const k = 1 - Math.exp(-dt / EYE_EASE_MS);
    let moving = false;
    for (const eye of this.eyes) {
      const goal = target ? pupilOffset(this.centreOf(eye), target, eye.rx, eye.ry) : { x: 0, y: 0 };
      const dx = goal.x - eye.x;
      const dy = goal.y - eye.y;
      if (Math.abs(dx) < 0.03 && Math.abs(dy) < 0.03) {
        this.place(eye, goal.x, goal.y);
      } else {
        this.place(eye, eye.x + dx * k, eye.y + dy * k);
        moving = true;
      }
    }
    return moving;
  }

  // -- setup ----------------------------------------------------------------

  private prepare(svg: SVGSVGElement): void {
    svg.classList.add('pk-root');
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', PKC_VIEWBOX);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    // The host carries the accessible name; a <title> would only add a hover tooltip.
    for (const el of Array.from(svg.querySelectorAll('title, desc'))) el.remove();
    prefixIds(svg, `pk${++instances}-`);

    for (const el of Array.from(svg.querySelectorAll<SVGElement>('[data-pk-fill], [data-pk-stroke]'))) {
      // Read both colors first: writing one inline style makes the browser re-serialize the other.
      if (el.localName === 'stop') {
        // A gradient stop has no fill: its colour is `stop-color`, and that is what the slot drives.
        this.bindColor(el, 'fill', 'stop-color', ownPaint(el, 'stop-color'));
        continue;
      }
      const own = { fill: ownPaint(el, 'fill'), stroke: ownPaint(el, 'stroke') };
      this.bindColor(el, 'fill', 'fill', own.fill);
      this.bindColor(el, 'stroke', 'stroke', own.stroke);
    }

    for (const el of Array.from(svg.querySelectorAll<SVGElement>('[data-pk-state], [data-pk-variant-group]'))) {
      const states = el.getAttribute('data-pk-state');
      const group = el.getAttribute('data-pk-variant-group');
      const variant = el.getAttribute('data-pk-variant');
      if (group && variant) {
        const options = this.groups.get(group) ?? [];
        if (!options.includes(variant)) options.push(variant);
        this.groups.set(group, options);
      }
      this.toggles.push({
        el,
        states: states === null ? null : states.split(/\s+/).filter(Boolean),
        group: group && variant ? group : null,
        variant: group && variant ? variant : null,
      });
      // From here on visibility is the engine's job: drop the standalone-file defaults.
      el.removeAttribute('display');
      el.style.removeProperty('display');
    }

    for (const el of Array.from(svg.querySelectorAll<SVGElement>('[data-pk-eye]'))) {
      const pupils = Array.from(el.querySelectorAll<SVGGraphicsElement>('[data-pk-pupil]'));
      if (pupils.length === 0) continue;
      const range = parseEyeRange(el.getAttribute('data-pk-eye-range')) ?? { rx: DEFAULT_EYE_RANGE, ry: DEFAULT_EYE_RANGE };
      this.eyes.push({ pupils, rx: range.rx, ry: range.ry, x: 0, y: 0, centre: null });
    }

    for (const el of Array.from(svg.querySelectorAll<SVGElement>('[data-pk-anim]'))) {
      const origin = parseOrigin(el.getAttribute('data-pk-origin'));
      if (origin) {
        el.style.setProperty('transform-box', 'view-box');
        el.style.setProperty('transform-origin', `${origin.x}px ${origin.y}px`);
      }
      const speed = Number(el.getAttribute('data-pk-speed') ?? '1');
      const phase = Number(el.getAttribute('data-pk-phase') ?? '0');
      el.style.setProperty('--pk-speed', String(Number.isFinite(speed) && speed > 0 ? speed : 1));
      el.style.setProperty('--pk-phase', String(Number.isFinite(phase) ? Math.min(1, Math.max(0, phase)) : 0));
    }
  }

  /**
   * Point a paint at its slot variable, keeping the file's own color as the fallback.
   * `hook` is the `data-pk-*` attribute naming the slot, `property` the CSS property it drives.
   */
  private bindColor(el: SVGElement, hook: 'fill' | 'stroke', property: PaintProperty, own: string | null): void {
    const ref = el.getAttribute(`data-pk-${hook}`);
    if (!ref) return;
    const fallback = own && !own.includes('var(') ? `, ${own}` : '';
    el.style.setProperty(property, `var(${slotVar(ref)}${fallback})`);
  }

  // -- config ---------------------------------------------------------------

  private applyColors(colors: Record<string, string>): void {
    const svg = this.svg;
    if (!svg) return;
    const resolved: Record<string, string> = {};
    for (const slot of this.manifest.colors ?? []) {
      resolved[slot.slot] = normalizeHex(colors[slot.slot]) ?? normalizeHex(slot.default) ?? '#000000';
    }
    for (const [name, value] of Object.entries(paletteVars(resolved))) svg.style.setProperty(name, value);
  }

  private applyVariants(variants: Record<string, string>): void {
    this.selected.clear();
    for (const [group, options] of this.groups) {
      const wanted = variants[group];
      const fallback = this.manifest.variants?.find((v) => v.group === group)?.default;
      const pick =
        wanted !== undefined && options.includes(wanted)
          ? wanted
          : fallback !== undefined && options.includes(fallback)
            ? fallback
            : options[0];
      this.selected.set(group, pick);
    }
  }

  private refreshVisibility(): void {
    for (const toggle of this.toggles) {
      const stateOk = toggle.states === null || toggle.states.includes(this.state);
      const variantOk = toggle.group === null || this.selected.get(toggle.group) === toggle.variant;
      if (stateOk && variantOk) toggle.el.style.removeProperty('display');
      else toggle.el.style.setProperty('display', 'none');
    }
    // A different pose or shape may move or reveal eyes: measure them again when next needed.
    for (const eye of this.eyes) eye.centre = null;
  }

  // -- motion ---------------------------------------------------------------

  private applyMotion(): void {
    const svg = this.svg;
    if (!svg) return;
    svg.setAttribute('data-pk-motion', this.motionOff ? 'reduced' : 'full');
    if (this.motionOff) {
      svg.classList.remove('pk-blink');
      for (const eye of this.eyes) this.place(eye, 0, 0);
    }
  }

  private place(eye: Eye, x: number, y: number): void {
    if (eye.x === x && eye.y === y) return;
    eye.x = x;
    eye.y = y;
    const transform = x === 0 && y === 0 ? '' : `translate(${round2(x)}px, ${round2(y)}px)`;
    for (const pupil of eye.pupils) {
      if (transform) pupil.style.setProperty('transform', transform);
      else pupil.style.removeProperty('transform');
    }
  }

  /** Rest position of the eye's pupil in viewBox units. */
  private centreOf(eye: Eye): Point {
    if (eye.centre) return eye.centre;
    const pupil = eye.pupils[0];
    const svg = this.svg;
    let centre: Point | null = null;
    try {
      if (svg && typeof pupil.getBBox === 'function' && typeof pupil.getScreenCTM === 'function') {
        const box = pupil.getBBox();
        const own = pupil.getScreenCTM();
        const root = svg.getScreenCTM();
        if (own && root && (box.width > 0 || box.height > 0)) {
          const local = root.inverse().multiply(own);
          const bx = box.x + box.width / 2;
          const by = box.y + box.height / 2;
          // The pupil's matrix includes its current offset: take it out to get the rest position.
          centre = {
            x: local.a * bx + local.c * by + local.e - eye.x,
            y: local.b * bx + local.d * by + local.f - eye.y,
          };
        }
      }
    } catch {
      centre = null;
    }
    centre ??= attributeCentre(pupil) ?? { x: 100, y: 100 };
    eye.centre = centre;
    return centre;
  }

  private scheduleBlink(): void {
    const win = this.win;
    const svg = this.svg;
    if (!win || !svg || this.destroyed) return;
    win.clearTimeout(this.blinkTimer);
    this.blinkTimer = 0;
    if (this.motionOff || svg.querySelector('[data-pk-blink]') === null) return;
    const wait = BLINK_MIN_MS + Math.random() * (BLINK_MAX_MS - BLINK_MIN_MS);
    this.blinkTimer = win.setTimeout(() => {
      if (!win.document.hidden && !this.motionOff) {
        svg.classList.add('pk-blink');
        win.clearTimeout(this.blinkEndTimer);
        this.blinkEndTimer = win.setTimeout(() => svg.classList.remove('pk-blink'), BLINK_MS + 40);
      }
      this.scheduleBlink();
    }, wait);
  }
}

/**
 * The color an element declares for itself: the inline style wins over the presentation
 * attribute, as in CSS (Inkscape writes `style="fill:#…"`, most other tools `fill="#…"`).
 */
export function ownPaint(el: Element, paint: PaintProperty): string | null {
  let value = el.getAttribute(paint)?.trim() ?? '';
  for (const declaration of (el.getAttribute('style') ?? '').split(';')) {
    const colon = declaration.indexOf(':');
    if (colon !== -1 && declaration.slice(0, colon).trim().toLowerCase() === paint) {
      value = declaration.slice(colon + 1).trim();
    }
  }
  return value || null;
}
