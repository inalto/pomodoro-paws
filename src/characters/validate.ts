// PKC v1 validator: every rule of docs/character-format.md, "Regole di validazione".
// Returns human-readable problems; an empty list means the character is valid.
import {
  PKC_ANIMS,
  PKC_MAX_BYTES,
  PKC_MAX_DRAWN_ELEMENTS,
  PKC_STATES,
  PKC_VERSION,
  PKC_VIEWBOX,
  isAllowedElement,
  isUnsafeAttribute,
  ownPaint,
  parseEyeRange,
  parseOrigin,
  parseSvg,
} from './engine';
import { NAME_RE, baseSlot, isDerivedName, isHexColor } from './palette';

/** A character id: lower-case letters, digits and dashes, starting with a letter. */
export const ID_RE = /^[a-z][a-z0-9-]*$/;
/** Elements that are never painted themselves: a colour hook on them would do nothing. */
const UNPAINTED: ReadonlySet<string> = new Set(['linearGradient', 'radialGradient', 'defs', 'clipPath', 'mask', 'title', 'desc']);
const MAX_EYE_RANGE = 20;

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function describe(el: Element): string {
  const marks = Array.from(el.attributes)
    .filter((a) => a.name.startsWith('data-pk-') || a.name === 'id')
    .map((a) => `${a.name}="${a.value}"`)
    .join(' ');
  return marks ? `<${el.tagName} ${marks}>` : `<${el.tagName}>`;
}

function isHiddenInFile(el: Element): boolean {
  if (el.getAttribute('display') === 'none') return true;
  return /(^|;)\s*display\s*:\s*none/i.test(el.getAttribute('style') ?? '');
}

function byteLength(text: string): number {
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
}

/** Elements whose content is drawn again for every `clip-path` / `mask` reference to them. */
const REDRAWN_BY_REFERENCE: ReadonlySet<string> = new Set(['clipPath', 'mask']);
/** Deeper than this (elements inside elements, references included) is not a drawing. */
const MAX_DEPTH = 256;

/**
 * How many elements the browser draws for this SVG: every element once, plus a full copy of what
 * each `<use>` points at (copies of copies included) and of each clip or mask referenced through
 * `url(#…)`. `Infinity` when a reference leads back to itself, `NaN` when the nesting is deeper
 * than any drawing needs (more than 256 levels).
 */
export function drawnElementCount(root: Element): number {
  const byId = new Map<string, Element>();
  for (const el of [root, ...Array.from(root.querySelectorAll('[id]'))]) {
    const id = el.getAttribute('id');
    if (id && !byId.has(id)) byId.set(id, el);
  }
  const targets = (el: Element): Element[] => {
    const found: Element[] = [];
    for (const attr of Array.from(el.attributes)) {
      if (attr.localName === 'href') {
        const target = el.localName === 'use' && attr.value.trim().startsWith('#') ? byId.get(attr.value.trim().slice(1)) : undefined;
        if (target) found.push(target);
        continue;
      }
      for (const match of attr.value.matchAll(/url\(\s*['"]?#([^)'"\s]+)/g)) {
        const target = byId.get(match[1]);
        if (target && REDRAWN_BY_REFERENCE.has(target.localName)) found.push(target);
      }
    }
    return found;
  };
  const known = new Map<Element, number>();
  const open = new Set<Element>();
  const count = (el: Element, depth: number): number => {
    const cached = known.get(el);
    if (cached !== undefined) return cached;
    if (open.has(el)) return Infinity;
    if (depth > MAX_DEPTH) return NaN;
    open.add(el);
    let n = 1;
    for (const next of [...targets(el), ...Array.from(el.children)]) {
      n += count(next, depth + 1);
      // Past the limit (or broken) is all the caller needs to know.
      if (!(n <= PKC_MAX_DRAWN_ELEMENTS)) break;
    }
    open.delete(el);
    known.set(el, n);
    return n;
  };
  return count(root, 0);
}

interface ManifestFacts {
  kind: string | null;
  slots: Set<string>;
  /** group → { options, default } */
  groups: Map<string, { options: Set<string>; fallback: string | null }>;
}

function checkManifest(manifest: unknown, errors: string[]): ManifestFacts {
  const facts: ManifestFacts = { kind: null, slots: new Set(), groups: new Map() };
  if (!isDict(manifest)) {
    errors.push('manifest: must be a JSON object');
    return facts;
  }
  if (manifest.pkc !== PKC_VERSION) errors.push(`manifest.pkc: must be ${PKC_VERSION}`);
  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id)) {
    errors.push('manifest.id: must be lower-case letters, digits and dashes, starting with a letter');
  }
  if (!isText(manifest.name)) errors.push('manifest.name: required');
  if (manifest.kind !== 'animal' && manifest.kind !== 'plant') errors.push('manifest.kind: must be "animal" or "plant"');
  else facts.kind = manifest.kind;
  if (!isText(manifest.author)) errors.push('manifest.author: required');
  if (!isText(manifest.license)) errors.push('manifest.license: required');

  if (!Array.isArray(manifest.colors)) {
    errors.push('manifest.colors: must be an array (it may be empty)');
  } else {
    manifest.colors.forEach((entry: unknown, i: number) => {
      const at = `manifest.colors[${i}]`;
      if (!isDict(entry)) {
        errors.push(`${at}: must be an object`);
        return;
      }
      const slot = entry.slot;
      if (typeof slot !== 'string' || !NAME_RE.test(slot)) {
        errors.push(`${at}.slot: must be lower-case words separated by dashes`);
      } else if (isDerivedName(slot)) {
        errors.push(`${at}.slot: "${slot}" ends with a reserved shade suffix (-dark, -light, -ink)`);
      } else if (facts.slots.has(slot)) {
        errors.push(`${at}.slot: "${slot}" is declared twice`);
      } else {
        facts.slots.add(slot);
      }
      if (!isText(entry.label)) errors.push(`${at}.label: required`);
      if (!isHexColor(entry.default)) errors.push(`${at}.default: must be a #rrggbb color`);
      if (entry.presets !== undefined) {
        if (!Array.isArray(entry.presets) || entry.presets.some((p: unknown) => !isHexColor(p))) {
          errors.push(`${at}.presets: must be an array of #rrggbb colors`);
        }
      }
    });
  }

  if (!Array.isArray(manifest.variants)) {
    errors.push('manifest.variants: must be an array (it may be empty)');
  } else {
    manifest.variants.forEach((entry: unknown, i: number) => {
      const at = `manifest.variants[${i}]`;
      if (!isDict(entry)) {
        errors.push(`${at}: must be an object`);
        return;
      }
      const options = new Set<string>();
      if (!isText(entry.label)) errors.push(`${at}.label: required`);
      if (!Array.isArray(entry.options) || entry.options.length < 2) {
        errors.push(`${at}.options: at least two options are required`);
      } else {
        entry.options.forEach((option: unknown, j: number) => {
          const oat = `${at}.options[${j}]`;
          if (!isDict(option)) {
            errors.push(`${oat}: must be an object`);
            return;
          }
          if (typeof option.id !== 'string' || !NAME_RE.test(option.id)) {
            errors.push(`${oat}.id: must be lower-case words separated by dashes`);
          } else if (options.has(option.id)) {
            errors.push(`${oat}.id: "${option.id}" is listed twice`);
          } else {
            options.add(option.id);
          }
          if (!isText(option.label)) errors.push(`${oat}.label: required`);
        });
      }
      const fallback = typeof entry.default === 'string' ? entry.default : null;
      if (fallback === null || !options.has(fallback)) errors.push(`${at}.default: must be one of the option ids`);
      const group = entry.group;
      if (typeof group !== 'string' || !NAME_RE.test(group)) {
        errors.push(`${at}.group: must be lower-case words separated by dashes`);
      } else if (facts.groups.has(group)) {
        errors.push(`${at}.group: "${group}" is declared twice`);
      } else {
        facts.groups.set(group, { options, fallback });
      }
    });
  }
  return facts;
}

/**
 * Checks a character against PKC v1.
 * @param svgText raw content of `character.svg`
 * @param manifest parsed content of `manifest.json`
 * @returns the list of problems; empty when the character is valid
 */
export function validateCharacter(svgText: string, manifest: unknown): string[] {
  const errors: string[] = [];
  const facts = checkManifest(manifest, errors);

  if (typeof svgText !== 'string' || svgText.trim() === '') {
    errors.push('svg: file is empty');
    return errors;
  }
  const bytes = byteLength(svgText);
  if (bytes > PKC_MAX_BYTES) errors.push(`svg: file is ${bytes} bytes, the limit is ${PKC_MAX_BYTES}`);

  const root = parseSvg(svgText);
  if (!root) {
    errors.push('svg: not a well-formed SVG document with an <svg> root');
    return errors;
  }

  // Root
  if (root.getAttribute('data-pk') !== String(PKC_VERSION)) errors.push(`svg: root must carry data-pk="${PKC_VERSION}"`);
  const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).join(' ');
  if (viewBox !== PKC_VIEWBOX) errors.push(`svg: root viewBox must be "${PKC_VIEWBOX}"`);

  const all = [root as Element, ...Array.from(root.querySelectorAll('*'))];

  // Forbidden content
  for (const el of all) {
    if (el !== root && !isAllowedElement(el)) {
      errors.push(`svg: element <${el.tagName}> is not allowed`);
      continue;
    }
    if (el !== root && el.localName === 'svg') errors.push('svg: nested <svg> elements are not allowed');
    for (const attr of Array.from(el.attributes)) {
      if (isUnsafeAttribute(attr.name, attr.value)) {
        errors.push(`svg: attribute ${attr.name} on ${describe(el)} is not allowed (event handler or external reference)`);
      }
    }
  }

  // Size once drawn: nested <use> and shared clips or masks multiply what a small file asks for.
  const drawn = drawnElementCount(root);
  if (Number.isNaN(drawn)) {
    errors.push(`svg: elements are nested more than ${MAX_DEPTH} levels deep`);
  } else if (drawn === Infinity) {
    errors.push('svg: a <use>, clip-path or mask reference leads back to itself');
  } else if (drawn > PKC_MAX_DRAWN_ELEMENTS) {
    errors.push(`svg: draws more than ${PKC_MAX_DRAWN_ELEMENTS} elements once every <use> copy and clip-path/mask reference is counted`);
  }

  // Colors
  const used = new Set<string>();
  for (const el of all) {
    for (const paint of ['fill', 'stroke'] as const) {
      const ref = el.getAttribute(`data-pk-${paint}`);
      if (ref === null) continue;
      if (UNPAINTED.has(el.localName)) {
        errors.push(`svg: ${describe(el)} is never painted, so data-pk-${paint} has no effect on it (put it on the shapes, or on the <stop>s of a gradient)`);
        continue;
      }
      const isStop = el.localName === 'stop';
      if (isStop && paint === 'stroke') {
        errors.push(`svg: ${describe(el)} is a gradient stop: its color slot goes in data-pk-fill (it drives stop-color), not data-pk-stroke`);
        continue;
      }
      if (!NAME_RE.test(ref)) {
        errors.push(`svg: data-pk-${paint}="${ref}" is not a valid slot name`);
        continue;
      }
      const slot = baseSlot(ref);
      used.add(slot);
      if (!facts.slots.has(slot)) errors.push(`svg: color slot "${slot}" is used but not declared in manifest.colors`);
      const property = isStop ? 'stop-color' : paint;
      const own = ownPaint(el, property);
      if (own === null || own === 'none' || own.includes('var(')) {
        errors.push(`svg: ${describe(el)} needs a plain ${property} color (attribute or inline style) as its standalone color`);
      }
    }
  }
  for (const slot of facts.slots) {
    if (!used.has(slot)) errors.push(`manifest: color slot "${slot}" is never used in the SVG`);
  }

  // Variants
  const variantsDrawn = new Map<string, Set<string>>();
  for (const el of all) {
    const group = el.getAttribute('data-pk-variant-group');
    const variant = el.getAttribute('data-pk-variant');
    if (group === null && variant === null) continue;
    if (group === null || variant === null) {
      errors.push(`svg: ${describe(el)} needs both data-pk-variant-group and data-pk-variant`);
      continue;
    }
    if (!NAME_RE.test(group) || !NAME_RE.test(variant)) {
      errors.push(`svg: ${describe(el)} has an invalid variant group or variant name`);
      continue;
    }
    if (!variantsDrawn.has(group)) variantsDrawn.set(group, new Set());
    variantsDrawn.get(group)?.add(variant);
    const declared = facts.groups.get(group);
    if (!declared) {
      errors.push(`svg: variant group "${group}" is used but not declared in manifest.variants`);
    } else if (!declared.options.has(variant)) {
      errors.push(`svg: variant "${group}/${variant}" is not an option in manifest.variants`);
    }
  }
  for (const [group, declared] of facts.groups) {
    for (const option of declared.options) {
      if (!variantsDrawn.get(group)?.has(option)) {
        errors.push(`manifest: variant "${group}/${option}" has no element in the SVG (use an empty <g> for "nothing")`);
      }
    }
  }

  // States
  for (const el of all) {
    const value = el.getAttribute('data-pk-state');
    if (value === null) continue;
    const states = value.split(/\s+/).filter(Boolean);
    const unknown = states.filter((s) => !(PKC_STATES as readonly string[]).includes(s));
    if (states.length === 0 || unknown.length > 0) {
      errors.push(`svg: data-pk-state="${value}" must list one or more of: ${PKC_STATES.join(', ')}`);
      continue;
    }
  }

  // Standalone look: opened without the engine, the file shows the default variants in the idle state.
  for (const el of all) {
    const states = el.getAttribute('data-pk-state');
    const group = el.getAttribute('data-pk-variant-group');
    if (states === null && group === null) continue;
    const fallback = group === null ? undefined : facts.groups.get(group)?.fallback;
    const otherVariant = typeof fallback === 'string' && el.getAttribute('data-pk-variant') !== fallback;
    const otherState = states !== null && !states.split(/\s+/).includes('idle');
    const hidden = isHiddenInFile(el);
    if ((otherVariant || otherState) && !hidden) {
      errors.push(`svg: ${describe(el)} is not part of the default idle look, so it needs display="none"`);
    } else if (!otherVariant && !otherState && hidden) {
      errors.push(`svg: ${describe(el)} is part of the default idle look, so it must not be hidden`);
    }
  }

  // Eyes
  const eyes = all.filter((el) => el.hasAttribute('data-pk-eye'));
  let tracking = 0;
  for (const eye of eyes) {
    if (eye.querySelector('[data-pk-pupil]') === null) {
      errors.push(`svg: ${describe(eye)} has no data-pk-pupil element inside`);
    } else {
      tracking += 1;
    }
    const range = parseEyeRange(eye.getAttribute('data-pk-eye-range'));
    if (!range || range.rx > MAX_EYE_RANGE || range.ry > MAX_EYE_RANGE || (range.rx === 0 && range.ry === 0)) {
      errors.push(`svg: data-pk-eye-range on ${describe(eye)} must be one or two numbers between 0 and ${MAX_EYE_RANGE}`);
    }
    if (eye.parentElement?.closest('[data-pk-eye]')) errors.push('svg: data-pk-eye elements cannot be nested');
  }
  if (tracking === 0) {
    errors.push(
      facts.kind === 'plant'
        ? 'svg: a plant needs a face too: at least one data-pk-eye with a data-pk-pupil inside'
        : 'svg: at least one data-pk-eye with a data-pk-pupil inside is required',
    );
  }
  for (const pupil of all.filter((el) => el.hasAttribute('data-pk-pupil'))) {
    if (pupil.closest('[data-pk-eye]') === null) errors.push(`svg: ${describe(pupil)} must be inside a data-pk-eye element`);
    if (pupil.hasAttribute('data-pk-eye')) errors.push('svg: an element cannot be both data-pk-eye and data-pk-pupil');
  }

  // Motion hooks
  for (const el of all) {
    const anim = el.getAttribute('data-pk-anim');
    if (anim !== null && !(PKC_ANIMS as readonly string[]).includes(anim)) {
      errors.push(`svg: data-pk-anim="${anim}" must be one of: ${PKC_ANIMS.join(', ')}`);
    }
    const origin = el.getAttribute('data-pk-origin');
    if (origin !== null && !parseOrigin(origin)) errors.push(`svg: data-pk-origin="${origin}" must be two numbers "x y"`);
    const speed = el.getAttribute('data-pk-speed');
    if (speed !== null && !(Number(speed) >= 0.25 && Number(speed) <= 4)) {
      errors.push(`svg: data-pk-speed="${speed}" must be a number between 0.25 and 4`);
    }
    const phase = el.getAttribute('data-pk-phase');
    if (phase !== null && !(phase.trim() !== '' && Number(phase) >= 0 && Number(phase) <= 1)) {
      errors.push(`svg: data-pk-phase="${phase}" must be a number between 0 and 1`);
    }
    if (anim === null && (origin !== null || speed !== null || phase !== null)) {
      errors.push(`svg: ${describe(el)} has data-pk-origin/speed/phase without data-pk-anim`);
    }
    const moved = [anim !== null, el.hasAttribute('data-pk-blink'), el.hasAttribute('data-pk-pupil')].filter(Boolean).length;
    if (moved > 1) errors.push(`svg: ${describe(el)} can be only one of data-pk-anim, data-pk-blink, data-pk-pupil`);
    if (moved > 0 && el.hasAttribute('transform')) {
      errors.push(`svg: ${describe(el)} is moved by the engine, so it cannot have a transform attribute (draw it at its final coordinates; a transformed <g> around it works only without data-pk-origin)`);
    }
    if (moved > 0 && el === root) errors.push('svg: the root element cannot carry data-pk-anim, data-pk-blink or data-pk-pupil');
    // data-pk-origin is read in the element's own coordinate system: under a transformed ancestor
    // that is no longer the viewBox, and the pivot would land somewhere else than drawn.
    if (origin !== null && el !== root) {
      const transformed: Element | null = el.parentElement?.closest('[transform]') ?? null;
      if (transformed && transformed !== root) {
        errors.push(`svg: ${describe(el)} has data-pk-origin but sits inside ${describe(transformed)}, which has a transform: the origin would not be in viewBox units (remove the transform from the ancestors, or bake it into the shapes)`);
      }
    }
  }

  return errors;
}
