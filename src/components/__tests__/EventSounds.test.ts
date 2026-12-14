// "Quale suono" (docs/custom-sounds-plan.md, §12): the choice for the start of a focus and the end
// of a break, its Prova, and what the row says when its sound is gone or its switch is off.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { getSoundLibrary, setSoundLibraryForTests, type SoundLibrary } from '@/audio/library';
import { createRecordLibrary, memoryRecordStore } from '@/audio/library-idb';
import { encodeWav, SOUND_RATE } from '@/audio/process';
import { t } from '@/i18n';
import { defaultPrefs } from '@/prefs';
import type { Prefs } from '@/types';
import EventSounds from '../EventSounds.vue';

const e = t.settings.sound.events;
const s = t.settings.sound;

const mocks = vi.hoisted(() => ({
  audio: { unlock: vi.fn(async () => {}), play: vi.fn() },
  commitPrefs: vi.fn(),
  commitResult: true,
  store: null as unknown as { app: { prefs: Prefs } },
}));
vi.mock('@/audio', () => ({ audio: mocks.audio }));
vi.mock('@/stores/app', async () => {
  const { reactive: r } = await import('vue');
  const { defaultPrefs: d } = await import('@/prefs');
  mocks.store = { app: r({ prefs: d() }) };
  return mocks.store;
});
vi.mock('@/commit', () => ({
  commitPrefs: (patch: Partial<Prefs>) => {
    mocks.commitPrefs(patch);
    if (mocks.commitResult) Object.assign(mocks.store.app.prefs, patch);
    return Promise.resolve(mocks.commitResult);
  },
}));

let library: SoundLibrary;
let wrapper: VueWrapper | null = null;

async function mountIt(): Promise<VueWrapper> {
  wrapper = mount(EventSounds, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

async function addSound(name: string, seed: number, gain = 1): Promise<string> {
  const samples = new Float32Array(SOUND_RATE / 2 + seed).fill(0.1);
  // Through the announcing wrapper, as the app does: a mounted group hears about it.
  return (await (await getSoundLibrary()).add(encodeWav(samples), { name, gain })).sound.id;
}

const select = (w: VueWrapper, event: 'start' | 'breakEnd') => w.get<HTMLSelectElement>(`[data-testid="event-${event}"]`);
const optionValues = (el: HTMLSelectElement): string[] => Array.from(el.options).map((o) => o.value);
const lastPatch = () => (mocks.commitPrefs.mock.calls.at(-1)?.[0] as Partial<Prefs>).sound!.eventSounds;
const prefs = () => mocks.store.app.prefs;
const hint = (w: VueWrapper, event: 'start' | 'breakEnd'): string | undefined => {
  const id = select(w, event).attributes('aria-describedby');
  return id ? document.getElementById(id)?.textContent ?? undefined : undefined;
};

beforeEach(() => {
  let clock = 1;
  library = createRecordLibrary(memoryRecordStore(), { now: () => clock++, persist: async () => true });
  setSoundLibraryForTests(library);
  mocks.store.app.prefs = reactive(defaultPrefs());
  mocks.commitResult = true;
  for (const fn of [mocks.commitPrefs, mocks.audio.unlock, mocks.audio.play]) fn.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setSoundLibraryForTests(null);
});

describe('the options', () => {
  it('start: the bell as always, a random meow, the bundled ones; no "no sound"', async () => {
    const w = await mountIt();
    const values = optionValues(select(w, 'start').element);
    expect(values.slice(0, 2)).toEqual(['bell', 'meow']);
    expect(values).not.toContain('none');
    expect(values.filter((v) => v.startsWith('bundled:'))).toHaveLength(15);
    expect(values).toContain('bundled:meow-01');
    expect(values).toContain('bundled:meow-15');
    expect(Array.from(select(w, 'start').element.options)[0].text).toBe(e.asAlways(e.bell));
  });

  it('end of a break: a random meow as always, the bell, no sound, the bundled ones', async () => {
    const w = await mountIt();
    const el = select(w, 'breakEnd').element;
    expect(optionValues(el).slice(0, 3)).toEqual(['meow', 'bell', 'none']);
    expect(el.options[0].text).toBe(e.asAlways(e.meow));
    expect(Array.from(el.options).find((o) => o.value === 'bundled:meow-03')?.text).toBe(s.custom.bundledName(3));
  });

  it('lists the user\'s sounds, switched off ones too, and not those whose file is missing', async () => {
    const one = await addSound('Fufi', 1);
    const two = await addSound('Spento', 2);
    await (await getSoundLibrary()).update(two, { enabled: false });
    const gone = await addSound('Perso', 3);
    const real = library.list.bind(library);
    library.list = async () => (await real()).map((x) => (x.id === gone ? { ...x, missing: true } : x));
    const w = await mountIt();
    const own = optionValues(select(w, 'start').element).filter((v) => v.startsWith('own:'));
    expect(own).toEqual([`own:${one}`, `own:${two}`]);
  });

  it('their group is not called "I tuoi miagolii" (that name belongs to the other group)', async () => {
    await addSound('Fufi', 1);
    const w = await mountIt();
    const labels = Array.from((w.element as HTMLElement).querySelectorAll<HTMLOptGroupElement>('optgroup')).map((g) => g.label);
    expect(labels).toContain(e.ownGroup);
    expect(labels).toContain(e.bundledGroup);
    expect(labels).not.toContain(t.settings.sound.custom.title);
    expect(e.ownGroup).not.toBe(t.settings.sound.custom.title);
  });

  it('shows a name as text, whatever it looks like', async () => {
    await addSound('<b>x</b>', 1);
    const w = await mountIt();
    expect(w.element.querySelector('option b')).toBeNull();
    expect(Array.from(select(w, 'start').element.options).some((o) => o.text === '<b>x</b>')).toBe(true);
  });

  it('follows the library when a sound is added', async () => {
    const w = await mountIt();
    expect(optionValues(select(w, 'start').element).some((v) => v.startsWith('own:'))).toBe(false);
    await addSound('Nuovo', 1);
    await flushPromises();
    expect(optionValues(select(w, 'start').element).some((v) => v.startsWith('own:'))).toBe(true);
  });

  it('is a group with a title and a label for each select', async () => {
    const w = await mountIt();
    const group = w.get('[data-testid="event-sounds"]');
    expect(group.attributes('role')).toBe('group');
    expect(document.getElementById(group.attributes('aria-labelledby')!)?.textContent).toBe(e.title);
    for (const event of ['start', 'breakEnd'] as const) {
      expect(document.getElementById(select(w, event).attributes('aria-labelledby')!)?.textContent)
        .toBe(event === 'start' ? e.start : e.breakEnd);
    }
  });
});

describe('choosing', () => {
  it('saves the choice of one event and leaves the other', async () => {
    const w = await mountIt();
    await select(w, 'start').setValue('bundled:meow-03');
    await flushPromises();
    expect(lastPatch()).toEqual({ start: 'bundled:meow-03', breakEnd: 'meow' });
    await select(w, 'breakEnd').setValue('none');
    await flushPromises();
    expect(lastPatch()).toEqual({ start: 'bundled:meow-03', breakEnd: 'none' });
    expect(prefs().sound.eventSounds).toEqual({ start: 'bundled:meow-03', breakEnd: 'none' });
    expect(select(w, 'breakEnd').element.value).toBe('none');
  });

  it('saves the rest of the sound preferences as they were, without sharing their arrays', async () => {
    prefs().sound.meowSet.bundledOff = ['meow-02'];
    const w = await mountIt();
    await select(w, 'start').setValue('meow');
    await flushPromises();
    const sound = (mocks.commitPrefs.mock.calls.at(-1)?.[0] as Partial<Prefs>).sound!;
    expect(sound.meowSet).toEqual({ source: 'all', bundledOff: ['meow-02'] });
    expect(sound.meowSet.bundledOff).not.toBe(prefs().sound.meowSet.bundledOff);
    expect(sound.master).toBe(0.7);
  });

  it('saves one of the user\'s sounds', async () => {
    const id = await addSound('Fufi', 1);
    const w = await mountIt();
    await select(w, 'breakEnd').setValue(`own:${id}`);
    await flushPromises();
    expect(lastPatch()).toEqual({ start: 'bell', breakEnd: `own:${id}` });
  });

  it('a save that fails puts the select back', async () => {
    mocks.commitResult = false;
    const w = await mountIt();
    await select(w, 'start').setValue('bundled:meow-09');
    await flushPromises();
    await nextTick();
    expect(select(w, 'start').element.value).toBe('bell');
    expect(prefs().sound.eventSounds.start).toBe('bell');
  });

  it('ignores a value that is not a choice for the event', async () => {
    const w = await mountIt();
    const el = select(w, 'start').element;
    const option = document.createElement('option');
    option.value = 'none';
    el.append(option);
    await select(w, 'start').setValue('none');
    await flushPromises();
    expect(mocks.commitPrefs).not.toHaveBeenCalled();
  });
});

describe('Prova', () => {
  it('unlocks, then plays the event\'s sound with force', async () => {
    const w = await mountIt();
    await w.get('[data-testid="try-event-start"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.unlock).toHaveBeenCalledTimes(1);
    expect(mocks.audio.play.mock.calls).toEqual([['bell', true]]);
    await w.get('[data-testid="try-event-breakEnd"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.play.mock.calls).toEqual([['bell', true], ['breakEnd', true]]);
    expect(mocks.audio.unlock.mock.invocationCallOrder[0]).toBeLessThan(mocks.audio.play.mock.invocationCallOrder[0]);
  });

  it('is named after the row', async () => {
    const w = await mountIt();
    expect(w.get('[data-testid="try-event-start"]').attributes('aria-label')).toBe(s.tryLabel(e.start));
    expect(w.get('[data-testid="try-event-breakEnd"]').attributes('aria-label')).toBe(s.tryLabel(e.breakEnd));
  });

  it('opening the group plays and unlocks nothing', async () => {
    await mountIt();
    expect(mocks.audio.unlock).not.toHaveBeenCalled();
    expect(mocks.audio.play).not.toHaveBeenCalled();
  });
});

describe('a choice that is gone', () => {
  const ID = '0123456789abcdef';

  it('a deleted sound is shown as such, selected, and the row says what plays instead', async () => {
    prefs().sound.eventSounds = { start: `own:${ID}`, breakEnd: `own:${ID}` };
    const w = await mountIt();
    const el = select(w, 'start').element;
    expect(el.value).toBe(`own:${ID}`);
    expect(el.selectedOptions[0].text).toBe(e.ownGone);
    expect(hint(w, 'start')).toBe(e.fallbackStart);
    expect(hint(w, 'breakEnd')).toBe(e.fallbackBreakEnd);
  });

  it('a sound whose file is missing says so, with its name', async () => {
    const id = await addSound('Fufi', 1);
    const real = library.list.bind(library);
    library.list = async () => (await real()).map((x) => ({ ...x, missing: true }));
    prefs().sound.eventSounds = { start: `own:${id}`, breakEnd: 'meow' };
    const w = await mountIt();
    expect(select(w, 'start').element.selectedOptions[0].text).toBe(e.ownMissing('Fufi'));
    expect(hint(w, 'start')).toBe(e.fallbackStart);
    expect(hint(w, 'breakEnd')).toBeUndefined();
  });

  it('a sound that is there is selected and says nothing', async () => {
    const id = await addSound('Fufi', 1);
    prefs().sound.eventSounds = { start: `own:${id}`, breakEnd: 'meow' };
    const w = await mountIt();
    expect(select(w, 'start').element.selectedOptions[0].text).toBe('Fufi');
    expect(hint(w, 'start')).toBeUndefined();
  });

  it('while the library cannot be read, nothing is claimed about the sound', async () => {
    library.list = async () => { throw new Error('io'); };
    prefs().sound.eventSounds = { start: `own:${ID}`, breakEnd: 'meow' };
    const w = await mountIt();
    expect(select(w, 'start').element.selectedOptions[0].text).toBe(e.ownUnknown);
    expect(hint(w, 'start')).toBeUndefined();
  });

  it('is fixed by choosing again, and a sound that comes back is chosen again', async () => {
    const id = await addSound('Fufi', 1);
    prefs().sound.eventSounds = { start: 'meow', breakEnd: `own:${id}` };
    await (await getSoundLibrary()).remove(id);
    const w = await mountIt();
    expect(hint(w, 'breakEnd')).toBe(e.fallbackBreakEnd);
    await addSound('Fufi', 1);
    await flushPromises();
    expect(hint(w, 'breakEnd')).toBeUndefined();
    expect(select(w, 'breakEnd').element.selectedOptions[0].text).toBe('Fufi');
  });
});

describe('a switch that is off', () => {
  it('each row names its own switch, and the select stays usable', async () => {
    prefs().sound.bell = false;
    const w = await mountIt();
    expect(hint(w, 'start')).toBe(e.off(s.bell));
    expect(hint(w, 'breakEnd')).toBeUndefined();
    expect(select(w, 'start').attributes('disabled')).toBeUndefined();
    prefs().sound.meow = false;
    await nextTick();
    expect(hint(w, 'breakEnd')).toBe(e.off(s.meow));
    await w.get('[data-testid="try-event-start"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.play).toHaveBeenCalledWith('bell', true);
  });

  it('the master switch is named first, for both rows, whatever the others say', async () => {
    prefs().sound.enabled = false;
    const w = await mountIt();
    expect(hint(w, 'start')).toBe(e.off(s.enabled));
    expect(hint(w, 'breakEnd')).toBe(e.off(s.enabled));
    prefs().sound.bell = false;
    await nextTick();
    expect(hint(w, 'start')).toBe(e.off(s.enabled));
    expect(select(w, 'start').attributes('disabled')).toBeUndefined();
  });

  it('the off hint wins over a lost sound', async () => {
    prefs().sound.bell = false;
    prefs().sound.eventSounds = { start: 'own:0123456789abcdef', breakEnd: 'meow' };
    const w = await mountIt();
    expect(hint(w, 'start')).toBe(e.off(s.bell));
  });
});
