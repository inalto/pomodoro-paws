// What the stored choice for an event may be (docs/custom-sounds-plan.md, §12).
import { describe, expect, it } from 'vitest';
import { defaultEventSounds, EVENT_DEFAULT, eventSoundsPrefs, OWN_SOUND_ID_RE, parseEventSound } from '../event-sounds';
import { SOUND_ID_RE } from '../library';

const ID = '0123456789abcdef';

describe('parseEventSound', () => {
  it('reads each kind of choice', () => {
    expect(parseEventSound('bell', 'start')).toEqual({ kind: 'bell' });
    expect(parseEventSound('meow', 'breakEnd')).toEqual({ kind: 'meow' });
    expect(parseEventSound('bundled:meow-07', 'start')).toEqual({ kind: 'bundled', id: 'meow-07' });
    expect(parseEventSound(`own:${ID}`, 'breakEnd')).toEqual({ kind: 'own', id: ID });
  });

  it('allows "none" only at the end of a break', () => {
    expect(parseEventSound('none', 'breakEnd')).toEqual({ kind: 'none' });
    expect(parseEventSound('none', 'start')).toBeNull();
  });

  it('refuses everything else', () => {
    for (const bad of [
      'bundled:meow-16', 'bundled:meow-00', 'bundled:', 'bundled', 'own:', `own:${ID.toUpperCase()}`,
      `own:${ID.slice(1)}`, `own:${ID}x`, 'own:../../etc', ' bell', 'Bell', 'default', '', 5, null, undefined, [], {}, ['bell'],
    ]) {
      expect(parseEventSound(bad, 'start'), String(bad)).toBeNull();
      expect(parseEventSound(bad, 'breakEnd'), String(bad)).toBeNull();
    }
  });

  it('has one rule for an own sound\'s id', () => {
    expect(SOUND_ID_RE).toBe(OWN_SOUND_ID_RE);
  });
});

describe('eventSoundsPrefs', () => {
  it('is what the app did before the choice existed', () => {
    expect(defaultEventSounds()).toEqual({ start: 'bell', breakEnd: 'meow' });
    expect(EVENT_DEFAULT).toEqual({ start: 'bell', breakEnd: 'meow' });
    expect(eventSoundsPrefs(undefined)).toEqual(defaultEventSounds());
  });

  it('keeps each valid field for its own event', () => {
    expect(eventSoundsPrefs({ start: 'meow', breakEnd: 'none' })).toEqual({ start: 'meow', breakEnd: 'none' });
    expect(eventSoundsPrefs({ start: 'bundled:meow-03', breakEnd: `own:${ID}` })).toEqual({
      start: 'bundled:meow-03', breakEnd: `own:${ID}`,
    });
  });

  it('turns "none" at the start into the bell, and keeps the other field', () => {
    expect(eventSoundsPrefs({ start: 'none', breakEnd: 'bell' })).toEqual({ start: 'bell', breakEnd: 'bell' });
  });

  it('repairs a field at a time', () => {
    expect(eventSoundsPrefs({ start: 'bundled:meow-99', breakEnd: 'none' })).toEqual({ start: 'bell', breakEnd: 'none' });
    expect(eventSoundsPrefs({ start: 'meow', breakEnd: 7 })).toEqual({ start: 'meow', breakEnd: 'meow' });
    expect(eventSoundsPrefs({ start: `own:${ID}x`, breakEnd: `own:${ID.toUpperCase()}` })).toEqual(defaultEventSounds());
  });

  it('gives the defaults for anything that is not an object, and drops unknown keys', () => {
    for (const raw of [null, 'bell', 3, [], [['start', 'meow']], true]) {
      expect(eventSoundsPrefs(raw)).toEqual(defaultEventSounds());
    }
    expect(eventSoundsPrefs({ start: 'meow', extra: 'x' })).toEqual({ start: 'meow', breakEnd: 'meow' });
    expect(Object.keys(eventSoundsPrefs({ start: 'meow', extra: 'x' })).sort()).toEqual(['breakEnd', 'start']);
  });
});
