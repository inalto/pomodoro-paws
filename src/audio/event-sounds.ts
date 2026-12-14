// What plays at the events the user can choose a sound for (docs/custom-sounds-plan.md, §12): the
// start of a focus and the end of a break. The choice is stored in `sound.eventSounds`; this module
// knows how to read it. It imports only types and the bundled ids, so the preferences can use it
// without loading the audio library.
import type { EventSounds } from '@/types';
import { BUNDLED_MEOW_IDS } from './meow-ids';

export type SoundEvent = keyof EventSounds;

/** What each event played before the choice existed, and what it plays when its sound is gone. */
export const EVENT_DEFAULT: Readonly<Record<SoundEvent, 'bell' | 'meow'>> = { start: 'bell', breakEnd: 'meow' };

/** An own sound's id: the same rule as the library's (library.ts re-exports this one). */
export const OWN_SOUND_ID_RE = /^[0-9a-f]{16}$/;

export function defaultEventSounds(): EventSounds {
  return { start: EVENT_DEFAULT.start, breakEnd: EVENT_DEFAULT.breakEnd };
}

export type ParsedEventSound =
  | { kind: 'bell' }
  | { kind: 'meow' }
  | { kind: 'none' }
  | { kind: 'bundled'; id: string }
  | { kind: 'own'; id: string };

/** What a stored choice means for `event`; null when it is not a valid choice for it. */
export function parseEventSound(raw: unknown, event: SoundEvent): ParsedEventSound | null {
  if (typeof raw !== 'string') return null;
  if (raw === 'bell' || raw === 'meow') return { kind: raw };
  // Nothing at the start would be the bell's own switch off: only the end of a break may be silent.
  if (raw === 'none') return event === 'breakEnd' ? { kind: 'none' } : null;
  if (raw.startsWith('bundled:')) {
    const id = raw.slice('bundled:'.length);
    return BUNDLED_MEOW_IDS.includes(id) ? { kind: 'bundled', id } : null;
  }
  if (raw.startsWith('own:')) {
    const id = raw.slice('own:'.length);
    return OWN_SOUND_ID_RE.test(id) ? { kind: 'own', id } : null;
  }
  return null;
}

/** Each field is kept when it is valid for its event, otherwise it is that event's default.
 *  Anything that is not an object gives the defaults; unknown keys are dropped. */
export function eventSoundsPrefs(raw: unknown): EventSounds {
  const stored = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = defaultEventSounds();
  if (parseEventSound(stored.start, 'start')) out.start = stored.start as EventSounds['start'];
  if (parseEventSound(stored.breakEnd, 'breakEnd')) out.breakEnd = stored.breakEnd as EventSounds['breakEnd'];
  return out;
}
