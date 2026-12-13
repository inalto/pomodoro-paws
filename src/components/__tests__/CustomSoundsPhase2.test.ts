// "I tuoi miagolii", Phase 2: which meows play (the choice, the switches, the last bundled one
// that stays on), rename, volume, files dropped on the group, the trim dialog by keyboard, and the
// sound pack's report. An in-memory library, a fake decoder, a store with just the prefs.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { setSoundLibraryForTests, SoundLibraryError, type SoundLibrary } from '@/audio/library';
import { createRecordLibrary, memoryRecordStore } from '@/audio/library-idb';
import { BUNDLED_MEOW_IDS } from '@/audio/meow-ids';
import { encodeWav, SOUND_RATE } from '@/audio/process';
import { toBase64 } from '@/audio/pack';
import { t } from '@/i18n';
import { defaultPrefs } from '@/prefs';
import type { Prefs } from '@/types';
import CustomSounds from '../CustomSounds.vue';
import { installDialogPolyfill } from './dialogPolyfill';

const c = t.settings.sound.custom;

const mocks = vi.hoisted(() => ({
  audio: {
    unlock: vi.fn(async () => {}),
    previewOwnMeow: vi.fn(async (_id: string) => true),
    previewBundledMeow: vi.fn(async (_id: string) => true),
    previewSamples: vi.fn(async (_s: Float32Array, _r: number, _g: number) => true),
    stopPreview: vi.fn(),
  },
  toast: vi.fn(),
  commitPrefs: vi.fn(),
  store: null as unknown as { app: { prefs: Prefs } },
  pickPackFile: vi.fn(),
  savePackFile: vi.fn(async (_name: string, _text: string) => true),
}));
vi.mock('@/audio', () => ({ audio: mocks.audio }));
vi.mock('@/toast', () => ({ toast: mocks.toast }));
vi.mock('@/stores/app', async () => {
  const { reactive: r } = await import('vue');
  const { defaultPrefs: d } = await import('@/prefs');
  mocks.store = { app: r({ prefs: d() }) };
  return mocks.store;
});
vi.mock('@/commit', () => ({
  commitPrefs: (patch: Partial<Prefs>) => {
    mocks.commitPrefs(patch);
    Object.assign(mocks.store.app.prefs, patch);
    return Promise.resolve(true);
  },
}));
vi.mock('@/audio/sound-files', () => ({
  usesSystemPicker: () => false,
  pickAudioFiles: async () => [],
  pickPackFile: mocks.pickPackFile,
  savePackFile: mocks.savePackFile,
}));

/** A "file" is a word the fake decoder understands: `tone:<s>`, `quiet:<s>:<from>:<to>`. */
function samplesFor(text: string): Float32Array {
  const [kind, arg] = text.split(':');
  if (kind !== 'tone') throw new Error('EncodingError');
  const out = new Float32Array(Math.round(Number(arg) * SOUND_RATE));
  for (let i = 0; i < out.length; i++) out[i] = 0.2 * Math.sin(i * 0.1);
  return out;
}

class FakeOfflineContext {
  async decodeAudioData(data: ArrayBuffer) {
    const samples = samplesFor(new TextDecoder().decode(data));
    return { numberOfChannels: 1, sampleRate: SOUND_RATE, duration: samples.length / SOUND_RATE, getChannelData: () => samples };
  }
}

let store: ReturnType<typeof memoryRecordStore>;
let library: SoundLibrary;
let wrapper: VueWrapper | null = null;

async function mountIt(): Promise<VueWrapper> {
  setSoundLibraryForTests(library);
  wrapper = mount(CustomSounds, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

async function settle(w: VueWrapper): Promise<void> {
  await vi.waitFor(() => {
    if (w.get('[data-testid="own-sounds-add"]').attributes('aria-disabled')) throw new Error('busy');
  });
  for (let i = 0; i < 4; i++) await flushPromises();
}

async function seed(names: string[]): Promise<void> {
  for (const [i, name] of names.entries()) {
    const s = new Float32Array(SOUND_RATE / 2 + i).fill(0.1);
    await library.add(encodeWav(s), { name, gain: 1 });
  }
}

const rows = (w: VueWrapper) => w.findAll('[data-own-sound-row]');
const toasts = () => mocks.toast.mock.calls.map(([message, kind]) => [message, kind]);
const lastMeowSet = () => (mocks.commitPrefs.mock.calls.at(-1)?.[0] as Partial<Prefs>).sound!.meowSet;

beforeAll(() => installDialogPolyfill());

beforeEach(() => {
  vi.stubGlobal('OfflineAudioContext', FakeOfflineContext);
  store = memoryRecordStore();
  let clock = 1;
  library = createRecordLibrary(store, { now: () => clock++, persist: async () => true });
  mocks.store.app.prefs = reactive(defaultPrefs());
  for (const fn of [mocks.toast, mocks.commitPrefs, mocks.audio.unlock, mocks.audio.previewSamples, mocks.audio.stopPreview, mocks.savePackFile]) fn.mockClear();
  mocks.pickPackFile.mockReset();
  mocks.audio.previewBundledMeow.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setSoundLibraryForTests(null);
  vi.unstubAllGlobals();
});

describe('which meows play', () => {
  it('"Solo i miei" waits for a sound of the user\'s that is on', async () => {
    const w = await mountIt();
    const mine = w.get('[data-testid="meow-source-mine"]');
    expect((w.get('[data-testid="meow-source-all"]').element as HTMLInputElement).checked).toBe(true);
    expect(mine.attributes()).toHaveProperty('disabled');
    expect(w.text()).toContain(c.sourceMineHint);
    expect(document.getElementById(mine.attributes('aria-describedby')!)?.textContent).toBe(c.sourceMineHint);

    await seed(['Fufi']);
    // seed() wrote straight to the store: announce the change, as another tab would.
    await (await import('@/audio/library')).getSoundLibrary().then((l) => l.remove('ffffffffffffffff'));
    await flushPromises();
    expect(mine.attributes()).not.toHaveProperty('disabled');
    await mine.setValue(true);
    expect(lastMeowSet()).toEqual({ source: 'mine', bundledOff: [] });
    expect((mine.element as HTMLInputElement).checked).toBe(true);
  });

  it('switching off the only sound of the user\'s shows "Inclusi e miei" again (stored choice kept)', async () => {
    await seed(['Fufi']);
    mocks.store.app.prefs.sound.meowSet = { source: 'mine', bundledOff: [] };
    const w = await mountIt();
    expect((w.get('[data-testid="meow-source-mine"]').element as HTMLInputElement).checked).toBe(true);
    const sw = rows(w)[0].get('[data-testid="own-sound-switch"]');
    expect(sw.attributes('role')).toBe('switch');
    expect(document.getElementById(sw.attributes('aria-labelledby')!)?.textContent).toBe('Fufi');
    await sw.setValue(false);
    await flushPromises();
    expect((await library.list())[0].enabled).toBe(false);
    expect((w.get('[data-testid="meow-source-all"]').element as HTMLInputElement).checked).toBe(true);
    expect(w.get('[data-testid="meow-source-mine"]').attributes()).toHaveProperty('disabled');
    // Kept after a reload of the list.
    wrapper!.unmount();
    const again = await mountIt();
    expect((rows(again)[0].get('[data-testid="own-sound-switch"]').element as HTMLInputElement).checked).toBe(false);
  });

  it('the bundled meows: Ascolta, switches, and the last one on stays on', async () => {
    const w = await mountIt();
    const bundled = w.get('[data-testid="bundled-meows"]');
    expect(bundled.element.tagName).toBe('DETAILS');
    expect(bundled.get('summary').text()).toBe('Miagolii inclusi (15)');
    const items = bundled.findAll('li');
    expect(items).toHaveLength(15);
    expect(items[0].text()).toContain('Miagolio 1');

    await items[2].get('[data-testid="bundled-listen"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.previewBundledMeow).toHaveBeenCalledWith('meow-03');
    mocks.audio.previewBundledMeow.mockResolvedValue(false);
    await items[2].get('[data-testid="bundled-listen"]').trigger('click');
    await flushPromises();
    expect(toasts()).toEqual([[c.playFailed('Miagolio 3'), 'error']]);

    await items[0].get('[data-testid="bundled-switch"]').setValue(false);
    expect(lastMeowSet()).toEqual({ source: 'all', bundledOff: ['meow-01'] });

    // All but the last off: its switch says why it cannot go off, and does not.
    mocks.store.app.prefs.sound.meowSet = { source: 'all', bundledOff: BUNDLED_MEOW_IDS.slice(0, 14) };
    await nextTick();
    const last = items[14].get('[data-testid="bundled-switch"]');
    expect(last.attributes('aria-disabled')).toBe('true');
    expect(document.getElementById(last.attributes('aria-describedby')!)?.textContent).toBe(c.keepOne);
    const calls = mocks.commitPrefs.mock.calls.length;
    await last.setValue(false);
    expect((last.element as HTMLInputElement).checked).toBe(true);
    expect(mocks.commitPrefs.mock.calls.length).toBe(calls);
    // Another one back on: the note goes, and the switch is free again.
    await items[0].get('[data-testid="bundled-switch"]').setValue(true);
    expect(lastMeowSet().bundledOff).toHaveLength(13);
    expect(w.find('[data-testid="bundled-keep-one"]').exists()).toBe(false);
  });
});

describe('rename and volume', () => {
  it('Rinomina: an inline field; Enter saves (cleaned), the focus goes back to the button', async () => {
    await seed(['Fufi']);
    const w = await mountIt();
    await rows(w)[0].get('[data-testid="own-sound-rename"]').trigger('click');
    await nextTick();
    const field = rows(w)[0].get('[data-testid="own-sound-name-field"]');
    expect(document.activeElement).toBe(field.element);
    expect(field.attributes('aria-label')).toBe('Nuovo nome per «Fufi»');
    expect((field.element as HTMLInputElement).value).toBe('Fufi');
    await field.setValue('  Micio‮   bello ');
    await field.trigger('keydown', { key: 'Enter' });
    for (let i = 0; i < 4; i++) await flushPromises();
    expect((await library.list())[0].name).toBe('Micio bello');
    expect(toasts()).toEqual([[c.renamed('Micio bello'), 'success']]);
    expect(rows(w)[0].get('.own-name').text()).toBe('Micio bello');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rinomina: Micio bello');
  });

  it('Esc cancels and gives the focus back; an empty name is refused, still editing', async () => {
    await seed(['Fufi']);
    const w = await mountIt();
    await rows(w)[0].get('[data-testid="own-sound-rename"]').trigger('click');
    await nextTick();
    let field = rows(w)[0].get('[data-testid="own-sound-name-field"]');
    await field.setValue('Altro');
    await field.trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(rows(w)[0].find('[data-testid="own-sound-name-field"]').exists()).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rinomina: Fufi');
    expect((await library.list())[0].name).toBe('Fufi');

    await rows(w)[0].get('[data-testid="own-sound-rename"]').trigger('click');
    await nextTick();
    field = rows(w)[0].get('[data-testid="own-sound-name-field"]');
    await field.setValue('   ');
    await rows(w)[0].get('[data-testid="own-sound-rename-save"]').trigger('click');
    await flushPromises();
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(rows(w)[0].get('[role="alert"]').text()).toBe(c.nameEmpty);
    expect(document.getElementById(field.attributes('aria-describedby')!)?.textContent).toBe(c.nameEmpty);
    await rows(w)[0].get('[data-testid="own-sound-rename-cancel"]').trigger('click');
    await flushPromises();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rinomina: Fufi');
  });

  it('the volume slider stores the gain when let go', async () => {
    await seed(['Fufi']);
    const w = await mountIt();
    const range = rows(w)[0].get('[data-testid="own-sound-volume"]');
    expect(range.attributes('aria-label')).toBe('Volume: Fufi');
    expect(range.attributes('aria-valuetext')).toBe('100%');
    await range.setValue('150');
    await range.trigger('change');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect((await library.list())[0].gain).toBe(1.5);
    expect(rows(w)[0].get('[data-testid="own-sound-volume"]').attributes('aria-valuetext')).toBe('150%');
  });

  it('a switch or volume change that cannot be saved is shown undone', async () => {
    await seed(['Fufi']);
    const w = await mountIt();
    const sw = rows(w)[0].get('[data-testid="own-sound-switch"]');
    store.failNext = new SoundLibraryError('io');
    await sw.setValue(false);
    for (let i = 0; i < 4; i++) await flushPromises();
    expect((await library.list())[0].enabled).toBe(true);
    expect(toasts()).toEqual([[c.switchFailed, 'error']]);
    expect((rows(w)[0].get('[data-testid="own-sound-switch"]').element as HTMLInputElement).checked).toBe(true);

    const range = rows(w)[0].get('[data-testid="own-sound-volume"]');
    store.failNext = new SoundLibraryError('io');
    await range.setValue('150'); // input, then change
    for (let i = 0; i < 4; i++) await flushPromises();
    expect((await library.list())[0].gain).toBe(1);
    const shown = rows(w)[0].get('[data-testid="own-sound-volume"]');
    expect(shown.attributes('aria-valuetext')).toBe('100%');
    expect((shown.element as HTMLInputElement).value).toBe('100');
  });
});

describe('dropping files on the group', () => {
  function dragEvent(type: string, files: File[]): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'none' } });
    return event;
  }

  it('shows where to let go, then adds the audio files and refuses the others', async () => {
    const w = await mountIt();
    const group = w.get('[data-testid="own-sounds"]').element;
    const enter = dragEvent('dragenter', []);
    group.dispatchEvent(enter);
    await nextTick();
    expect(enter.defaultPrevented).toBe(true);
    expect(w.get('[data-testid="own-sounds-drop"]').text()).toBe(c.dropHint);
    const over = dragEvent('dragover', []);
    group.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect((over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect).toBe('copy');

    const drop = dragEvent('drop', [
      new File(['tone:1'], 'Fufi.wav', { type: 'audio/wav' }),
      new File(['ciao'], 'note.txt', { type: 'text/plain' }),
      new File(['tone:1.5'], 'Senza tipo.m4a'),
    ]);
    group.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    await nextTick();
    expect(w.find('[data-testid="own-sounds-drop"]').exists()).toBe(false);
    await settle(w);
    expect(toasts()).toEqual([
      [c.undecodable('note.txt'), 'error'],
      [c.added('Fufi'), 'success'],
      [c.added('Senza tipo'), 'success'],
    ]);
    expect(rows(w)).toHaveLength(2);
  });

  it('a drag leaving the group takes the frame away; a drag without files is not ours', async () => {
    const w = await mountIt();
    const group = w.get('[data-testid="own-sounds"]').element;
    group.dispatchEvent(dragEvent('dragenter', []));
    group.dispatchEvent(dragEvent('dragleave', []));
    await nextTick();
    expect(w.find('[data-testid="own-sounds-drop"]').exists()).toBe(false);
    const text = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(text, 'dataTransfer', { value: { types: ['text/plain'], files: [] } });
    group.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
  });
});

describe('the trim dialog', () => {
  async function pick(w: VueWrapper, name: string, content: string): Promise<void> {
    const input = w.get('[data-testid="own-sounds-file"]');
    Object.defineProperty(input.element, 'files', { value: [new File([content], name)], configurable: true });
    await input.trigger('change');
    await vi.waitFor(() => {
      if (!document.querySelector('[data-testid="trim-dialog"][open]')) throw new Error('not open');
    });
    await flushPromises();
  }

  it('opens for a sound over 5 s; the keyboard moves the window; Taglia e aggiungi keeps 5 s', async () => {
    const w = await mountIt();
    await pick(w, 'Lungo.wav', 'tone:7');
    const dialog = w.get('[data-testid="trim-dialog"]');
    expect(dialog.get('h2').text()).toBe('Taglia «Lungo»');
    expect(dialog.text()).toContain('Il suono dura 7,0 s: verranno usati 5 secondi.');
    const slider = dialog.get('[data-testid="trim-slider"]');
    expect(document.activeElement).toBe(slider.element);
    expect(document.querySelector(`label[for="${slider.attributes('id')}"]`)?.textContent).toBe(c.trimSlider);
    expect(slider.attributes('aria-valuetext')).toBe('da 0,0 s a 5,0 s');
    expect(document.getElementById(slider.attributes('aria-describedby')!)?.textContent).toBe(c.trimKeys);

    await slider.trigger('keydown', { key: 'ArrowRight' });
    await slider.trigger('keydown', { key: 'ArrowRight' });
    expect(slider.attributes('aria-valuetext')).toBe('da 0,2 s a 5,2 s');
    await slider.trigger('keydown', { key: 'PageUp' });
    expect(slider.attributes('aria-valuetext')).toBe('da 1,2 s a 6,2 s');
    await slider.trigger('keydown', { key: 'End' });
    expect(slider.attributes('aria-valuetext')).toMatch(/^da 2,0 s a 7,0 s$/);
    await slider.trigger('keydown', { key: 'Home' });
    await slider.trigger('keydown', { key: 'ArrowLeft' });
    expect(slider.attributes('aria-valuetext')).toBe('da 0,0 s a 5,0 s');
    await slider.trigger('keydown', { key: 'PageUp' });
    expect(dialog.get('[data-testid="trim-shown"]').text()).toBe('Selezione: da 1,0 s a 6,0 s');

    await dialog.get('[data-testid="trim-listen"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.previewSamples).toHaveBeenCalledTimes(1);
    expect(mocks.audio.previewSamples.mock.calls[0][0]).toHaveLength(5 * SOUND_RATE);
    expect(mocks.audio.stopPreview).not.toHaveBeenCalled();

    await dialog.get('[data-testid="trim-confirm"]').trigger('click');
    await settle(w);
    // The selection still playing stops with the dialog.
    expect(mocks.audio.stopPreview).toHaveBeenCalled();
    expect(document.querySelector('[data-testid="trim-dialog"][open]')).toBeNull();
    expect(toasts()).toEqual([[c.added('Lungo'), 'success']]);
    const [sound] = await library.list();
    expect(sound.durationMs).toBe(5000);
  });

  it('Annulla (or Esc) adds nothing and goes on with the next file', async () => {
    const w = await mountIt();
    const input = w.get('[data-testid="own-sounds-file"]');
    Object.defineProperty(input.element, 'files', {
      value: [new File(['tone:8'], 'Lungo.wav'), new File(['tone:1'], 'Corto.wav')], configurable: true,
    });
    await input.trigger('change');
    await vi.waitFor(() => {
      if (!document.querySelector('[data-testid="trim-dialog"][open]')) throw new Error('not open');
    });
    // Esc: the platform fires `cancel` on the dialog.
    await w.get('[data-testid="trim-listen"]').trigger('click');
    await flushPromises();
    w.get('[data-testid="trim-dialog"]').element.dispatchEvent(new Event('cancel', { cancelable: true }));
    await settle(w);
    expect(mocks.audio.stopPreview).toHaveBeenCalled();
    expect(toasts()).toEqual([[c.added('Corto'), 'success']]);
    expect(await library.list()).toHaveLength(1);
  });
});

describe('the sound pack', () => {
  it('exports the user\'s sounds; Esporta has nothing to do without any', async () => {
    const w = await mountIt();
    const exportButton = w.get('[data-testid="sound-pack-export"]');
    expect(exportButton.attributes('aria-disabled')).toBe('true');
    await exportButton.trigger('click');
    await flushPromises();
    expect(mocks.savePackFile).not.toHaveBeenCalled();

    await seed(['Uno', 'Due']);
    wrapper!.unmount();
    const again = await mountIt();
    await again.get('[data-testid="sound-pack-export"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    const [name, text] = mocks.savePackFile.mock.calls[0];
    expect(name).toMatch(/^pomodoro-paws-suoni-\d{4}-\d{2}-\d{2}\.pks\.json$/);
    expect(JSON.parse(text).sounds.map((s: { name: string }) => s.name)).toEqual(['Uno', 'Due']);
    expect(toasts()).toEqual([[c.packExported(2), 'success']]);
  });

  it('imports and reports what was added, already there and discarded', async () => {
    await seed(['Uno']);
    const [mine] = await library.list();
    const existing = (await library.read(mine.id))!;
    const fresh = encodeWav(new Float32Array(SOUND_RATE).fill(0.05));
    mocks.pickPackFile.mockResolvedValue({
      name: 'amici.pks.json',
      text: JSON.stringify({
        pks: 1,
        sounds: [
          { name: 'Di nuovo', gain: 1, wav: toBase64(existing) },
          { name: 'Nuovo', gain: 2, wav: toBase64(fresh) },
          { name: 'Rotto', gain: 1, wav: 'AAAA' },
        ],
      }),
    });
    const w = await mountIt();
    await w.get('[data-testid="sound-pack-import"]').trigger('click');
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
    await flushPromises();
    expect(toasts()).toEqual([['Importazione finita: 1 aggiunto, 1 già presente, 1 scartato.', 'success']]);
    expect(rows(w).map((r) => r.get('.own-name').text())).toEqual(['Uno', 'Nuovo']);
  });

  it('refuses a file that is not a pack, or too large, with its reason', async () => {
    const w = await mountIt();
    const run = async (picked: unknown) => {
      mocks.pickPackFile.mockResolvedValue(picked);
      await w.get('[data-testid="sound-pack-import"]').trigger('click');
      for (let i = 0; i < 4; i++) await flushPromises();
    };
    await run({ name: 'enorme.pks.json', text: null });
    await run({ name: 'storico.json', text: '{"format":"pomodoro-paws"}' });
    await run({ name: 'futuro.pks.json', text: '{"pks":2,"sounds":[]}' });
    await run(null);
    expect(toasts()).toEqual([
      [c.packTooLarge('enorme.pks.json'), 'error'],
      [c.packNotPack('storico.json'), 'error'],
      [c.packNewer('futuro.pks.json'), 'error'],
    ]);
  });
});

describe('the words', () => {
  it('the pack report agrees with how many were left out; the trim keys name Home and End', () => {
    const report = (leftOut: number) => c.packReport({ added: 0, present: 0, discarded: 0, leftOut, failed: 'io' });
    expect(report(1)).toContain('1 rimasto fuori: non sono riuscito a salvarlo.');
    expect(report(2)).toContain('2 rimasti fuori: non sono riuscito a salvarli.');
    expect(c.trimKeys).toContain('Inizio e Fine');
  });
});
