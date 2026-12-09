// Defaults and normalization for UI preferences (stored by the core as an opaque blob).
import type { CharacterConfig, Prefs } from '@/types';

export const DEFAULT_CHARACTER: CharacterConfig = { id: 'cat', colors: {}, variants: {} };

export function defaultPrefs(): Prefs {
  return {
    theme: 'system',
    motion: 'system',
    sound: {
      enabled: true,
      master: 0.7,
      bell: true,
      meow: true,
      tick: false,
      ambient: { rain: 0, cafe: 0, lofi: 0 },
    },
    character: { ...DEFAULT_CHARACTER },
    characterMemory: {},
    background: { id: 'paper', color: null },
    askDailyGoal: true,
    defaultGoal: 8,
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function merge<T>(base: T, raw: unknown): T {
  if (!isObject(base) || !isObject(raw)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(raw)) {
    const current = out[key];
    if (isObject(current) && isObject(value)) out[key] = merge(current, value);
    else if (current === undefined || current === null || typeof current === typeof value) out[key] = value;
  }
  return out as T;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** Turn whatever is stored (possibly from an older version, or null) into valid Prefs. */
export function normalizePrefs(raw: unknown): Prefs {
  const p = merge(defaultPrefs(), raw);
  if (!['system', 'light', 'dark'].includes(p.theme)) p.theme = 'system';
  if (!['system', 'reduced', 'full'].includes(p.motion)) p.motion = 'system';
  p.sound.master = clamp01(p.sound.master);
  for (const id of ['rain', 'cafe', 'lofi'] as const) p.sound.ambient[id] = clamp01(p.sound.ambient[id]);
  if (typeof p.character?.id !== 'string' || !p.character.id) p.character = { ...DEFAULT_CHARACTER };
  p.character.colors ??= {};
  p.character.variants ??= {};
  p.defaultGoal = Math.min(48, Math.max(1, Math.round(p.defaultGoal) || 8));
  return p;
}
