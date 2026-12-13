// "I tuoi miagolii": every state of the group, with an in-memory library and a fake decoder.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { setSoundLibraryForTests, SoundLibraryError, type CustomSound, type SoundLibrary } from '@/audio/library';
import { createRecordLibrary, memoryRecordStore } from '@/audio/library-idb';
import { encodeWav, MAX_FILE_BYTES, MAX_SOUNDS, SOUND_RATE } from '@/audio/process';
import { t } from '@/i18n';
import CustomSounds from '../CustomSounds.vue';

const c = t.settings.sound.custom;

const mocks = vi.hoisted(() => ({
  audio: { unlock: vi.fn(async () => {}), previewOwnMeow: vi.fn(async (_id: string) => true), stopPreview: vi.fn() },
  toast: vi.fn(),
  tauri: false,
}));
vi.mock('@/audio', () => ({ audio: mocks.audio }));
vi.mock('@/config', async (original) => ({
  ...(await original<typeof import('@/config')>()),
  get IS_TAURI() { return mocks.tauri; },
}));
vi.mock('@/toast', () => ({ toast: mocks.toast }));
vi.mock('@/components/ConfirmDialog.vue', () => ({
  default: defineComponent({
    name: 'ConfirmDialog',
    props: { open: Boolean, title: String, message: String, confirmLabel: String, danger: Boolean },
    emits: ['confirm', 'cancel'],
    setup(props, { emit }) {
      return () =>
        props.open
          ? h('div', { role: 'alertdialog', 'data-testid': 'confirm' }, [
              h('p', { 'data-testid': 'confirm-message' }, `${props.title} ${props.message}`),
              h('button', { 'data-testid': 'confirm-yes', onClick: () => emit('confirm') }, props.confirmLabel),
              h('button', { 'data-testid': 'confirm-no', onClick: () => emit('cancel') }, 'Annulla'),
            ])
          : null;
    },
  }),
}));

/** A "file" is a word the fake decoder understands: `tone:<s>`, `silence`, `bad`. */
function samplesFor(text: string): Float32Array {
  const [kind, arg] = text.split(':');
  if (kind === 'silence') return new Float32Array(SOUND_RATE);
  if (kind !== 'tone') throw new Error('EncodingError');
  const seconds = Number(arg);
  const out = new Float32Array(Math.round(seconds * SOUND_RATE));
  for (let i = 0; i < out.length; i++) out[i] = 0.2 * Math.sin(i * 0.1);
  return out;
}

class FakeOfflineContext {
  constructor(readonly channels: number, readonly length: number, readonly sampleRate: number) {}
  async decodeAudioData(data: ArrayBuffer) {
    const samples = samplesFor(new TextDecoder().decode(data));
    return { numberOfChannels: 1, sampleRate: SOUND_RATE, getChannelData: () => samples };
  }
}

function audioFile(name: string, content: string, size?: number): File {
  const file = new File([content], name);
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
}

let store: ReturnType<typeof memoryRecordStore>;
let library: SoundLibrary;
let wrapper: VueWrapper | null = null;

async function mountIt(lib: SoundLibrary = library): Promise<VueWrapper> {
  setSoundLibraryForTests(lib);
  wrapper = mount(CustomSounds, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

async function pickFiles(w: VueWrapper, files: File[]): Promise<void> {
  const input = w.get('[data-testid="own-sounds-file"]');
  Object.defineProperty(input.element, 'files', { value: files, configurable: true });
  await input.trigger('change');
  // Reading, hashing and storing are real async work: wait until the group is idle again.
  await vi.waitFor(() => {
    if (w.get('[data-testid="own-sounds-add"]').attributes('aria-disabled')) throw new Error('busy');
  });
  await flushPromises();
}

const rows = (w: VueWrapper) => w.findAll('[data-own-sound-row]');
const toasts = () => mocks.toast.mock.calls.map(([message, kind]) => [message, kind]);

async function seed(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    const s = new Float32Array(SOUND_RATE / 2 + i);
    s.fill(0.1);
    await library.add(encodeWav(s), { name: `Suono ${i + 1}`, gain: 1 });
  }
}

beforeEach(() => {
  vi.stubGlobal('OfflineAudioContext', FakeOfflineContext);
  store = memoryRecordStore();
  let clock = 1;
  library = createRecordLibrary(store, { now: () => clock++, persist: async () => true });
  mocks.toast.mockClear();
  mocks.tauri = false;
  mocks.audio.unlock.mockClear();
  mocks.audio.previewOwnMeow.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setSoundLibraryForTests(null);
  vi.unstubAllGlobals();
});

describe('CustomSounds', () => {
  it('starts empty, with a labelled group and the picker', async () => {
    const w = await mountIt();
    const group = w.get('[role="group"]');
    const title = w.get('h3');
    expect(title.text()).toBe(c.title);
    expect(group.attributes('aria-labelledby')).toBe(title.attributes('id'));
    expect(w.get('[data-testid="own-sounds-empty"]').text()).toBe(c.empty);
    expect(w.get('[data-testid="own-sounds-add"]').text()).toBe(c.add);
    const input = w.get('[data-testid="own-sounds-file"]');
    expect(input.attributes('accept')).toBe('.mp3,.wav,.ogg,.oga,.m4a,.aac');
    expect(input.attributes('tabindex')).toBe('-1');
    expect(input.attributes()).toHaveProperty('multiple');
  });

  it('the button opens the picker', async () => {
    const w = await mountIt();
    const click = vi.spyOn(w.get('[data-testid="own-sounds-file"]').element as HTMLInputElement, 'click');
    await w.get('[data-testid="own-sounds-add"]').trigger('click');
    expect(click).toHaveBeenCalled();
  });

  it('adds a file at once, lists it with its duration and named buttons', async () => {
    const w = await mountIt();
    await pickFiles(w, [audioFile('Fufi.mp3', 'tone:1.2')]);
    expect(toasts()).toEqual([[c.added('Fufi'), 'success']]);
    expect(rows(w)).toHaveLength(1);
    const row = rows(w)[0];
    expect(row.text()).toContain('Fufi');
    expect(row.text()).toContain('1,2 s');
    expect(row.get('[data-testid="own-sound-listen"]').attributes('aria-label')).toBe('Ascolta: Fufi');
    expect(row.get('[data-testid="own-sound-remove"]').attributes('aria-label')).toBe('Elimina: Fufi');
    expect(w.get('ul').attributes('aria-label')).toBe(c.listLabel);
    expect(w.find('[data-testid="own-sounds-empty"]').exists()).toBe(false);
  });

  it('says when the same sound is added again', async () => {
    const w = await mountIt();
    await pickFiles(w, [audioFile('Fufi.mp3', 'tone:1')]);
    await pickFiles(w, [audioFile('Altro nome.wav', 'tone:1')]);
    expect(toasts()[1]).toEqual([c.duplicate('Fufi'), 'info']);
    expect(rows(w)).toHaveLength(1);
  });

  it('gives each refused file its reason', async () => {
    const w = await mountIt();
    await pickFiles(w, [
      audioFile('enorme.wav', 'tone:1', MAX_FILE_BYTES + 1),
      audioFile('strano.ogg', 'bad'),
      audioFile('muto.wav', 'silence'),
      audioFile('corto.wav', 'tone:0.1'),
    ]);
    // (Longer than 5 s is no longer refused: it opens the trim dialog, CustomSoundsPhase2.test.ts.)
    expect(toasts()).toEqual([
      [c.tooLarge('enorme.wav'), 'error'],
      [c.undecodable('strano.ogg'), 'error'],
      [c.tooShort('muto.wav'), 'error'],
      [c.tooShort('corto.wav'), 'error'],
    ]);
    expect(rows(w)).toHaveLength(0);
  });

  it('stops at 20, before decoding anything', async () => {
    await seed(MAX_SOUNDS);
    const w = await mountIt();
    expect(rows(w)).toHaveLength(MAX_SOUNDS);
    const decode = vi.spyOn(FakeOfflineContext.prototype, 'decodeAudioData');
    await pickFiles(w, [audioFile('uno.wav', 'tone:1'), audioFile('due.wav', 'tone:2')]);
    expect(toasts()).toEqual([[c.limit, 'error']]);
    expect(decode).not.toHaveBeenCalled();
  });

  it('says when there is no space left, and when saving fails otherwise', async () => {
    const w = await mountIt();
    store.failNext = new SoundLibraryError('space');
    await pickFiles(w, [audioFile('Fufi.mp3', 'tone:1')]);
    store.failNext = new SoundLibraryError('io');
    await pickFiles(w, [audioFile('Fufi.mp3', 'tone:1')]);
    expect(toasts()).toEqual([[c.noSpace, 'error'], [c.saveFailed('Fufi.mp3'), 'error']]);
    expect(rows(w)).toHaveLength(0);
  });

  it('says so when the sound cannot be prepared (no SHA-256 on a page served over plain http)', async () => {
    const w = await mountIt();
    const digest = vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(new Error('insecure context'));
    await pickFiles(w, [audioFile('Fufi.mp3', 'tone:1')]);
    digest.mockRestore();
    expect(toasts()).toEqual([[c.saveFailed('Fufi.mp3'), 'error']]);
    expect(rows(w)).toHaveLength(0);
  });

  it('adds several files, each with its own outcome', async () => {
    const w = await mountIt();
    await pickFiles(w, [audioFile('a.wav', 'tone:1'), audioFile('b.wav', 'bad'), audioFile('c.wav', 'tone:2')]);
    expect(toasts()).toEqual([[c.added('a'), 'success'], [c.undecodable('b.wav'), 'error'], [c.added('c'), 'success']]);
    expect(rows(w).map((r) => r.get('.own-name').text())).toEqual(['a', 'c']);
  });

  it('Ascolta plays that sound through the engine', async () => {
    await seed(1);
    const w = await mountIt();
    const [sound] = await library.list();
    await rows(w)[0].get('[data-testid="own-sound-listen"]').trigger('click');
    await flushPromises();
    expect(mocks.audio.unlock).toHaveBeenCalled();
    expect(mocks.audio.previewOwnMeow).toHaveBeenCalledWith(sound.id);
    expect(toasts()).toEqual([]);
    mocks.audio.previewOwnMeow.mockResolvedValue(false);
    await rows(w)[0].get('[data-testid="own-sound-listen"]').trigger('click');
    await flushPromises();
    expect(toasts()).toEqual([[c.playFailed('Suono 1'), 'error']]);
  });

  it('asks before removing; Annulla keeps it', async () => {
    await seed(1);
    const w = await mountIt();
    await rows(w)[0].get('[data-testid="own-sound-remove"]').trigger('click');
    expect(w.get('[data-testid="confirm-message"]').text()).toBe('Eliminare «Suono 1»? Non si può annullare.');
    await w.get('[data-testid="confirm-no"]').trigger('click');
    await flushPromises();
    expect(rows(w)).toHaveLength(1);
    expect(w.find('[data-testid="confirm"]').exists()).toBe(false);
  });

  it('removes, then puts the focus on the next row, the previous one, then the add button', async () => {
    await seed(3);
    const w = await mountIt();
    const remove = async (index: number) => {
      await rows(w)[index].get('[data-testid="own-sound-remove"]').trigger('click');
      await w.get('[data-testid="confirm-yes"]').trigger('click');
      for (let i = 0; i < 4; i++) await flushPromises();
    };
    await remove(0);
    expect(rows(w).map((r) => r.get('.own-name').text())).toEqual(['Suono 2', 'Suono 3']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ascolta: Suono 2');
    await remove(1);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ascolta: Suono 2');
    await remove(0);
    expect(rows(w)).toHaveLength(0);
    expect(document.activeElement?.getAttribute('data-testid')).toBe('own-sounds-add');
    expect(toasts().at(-1)).toEqual([c.removed('Suono 2'), 'success']);
    expect(w.find('[data-testid="own-sounds-empty"]').exists()).toBe(true);
  });

  it('a sound whose file is gone says so and can only be removed', async () => {
    const sound: CustomSound = { id: 'aaaaaaaaaaaaaaaa', name: 'Perso', durationMs: 900, gain: 1, addedAt: 1, enabled: true, missing: true };
    let listed = [sound];
    const w = await mountIt({
      list: async () => listed,
      read: async () => null,
      add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); },
      remove: async () => { listed = []; },
    });
    const row = rows(w)[0];
    expect(row.text()).toContain(c.missing);
    expect(row.find('[data-testid="own-sound-listen"]').exists()).toBe(false);
    await row.get('[data-testid="own-sound-remove"]').trigger('click');
    await w.get('[data-testid="confirm-yes"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(rows(w)).toHaveLength(0);
  });

  it('a failed removal is told', async () => {
    const sound: CustomSound = { id: 'aaaaaaaaaaaaaaaa', name: 'Uno', durationMs: 900, gain: 1, addedAt: 1, enabled: true };
    const w = await mountIt({
      list: async () => [sound], read: async () => null,
      add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); },
      remove: async () => { throw new SoundLibraryError('io'); },
    });
    await rows(w)[0].get('[data-testid="own-sound-remove"]').trigger('click');
    await w.get('[data-testid="confirm-yes"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(toasts()).toEqual([[c.removeFailed, 'error']]);
    expect(rows(w)).toHaveLength(1);
  });

  it('where nothing can be stored it says so and offers no button', async () => {
    const w = await mountIt({
      list: async () => { throw new SoundLibraryError('unavailable'); },
      read: async () => null, add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {},
    });
    expect(w.get('[data-testid="own-sounds-unavailable"]').text()).toBe(c.unavailable);
    expect(w.find('[data-testid="own-sounds-add"]').exists()).toBe(false);
  });

  it('in the app a list that cannot be read offers Riprova and keeps the add button', async () => {
    mocks.tauri = true;
    const sound: CustomSound = { id: 'aaaaaaaaaaaaaaaa', name: 'Uno', durationMs: 900, gain: 1, addedAt: 1, enabled: true };
    let fail: SoundLibraryError | null = new SoundLibraryError('unavailable');
    const w = await mountIt({
      list: async () => { if (fail) throw fail; return [sound]; },
      read: async () => null, add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {},
    });
    expect(w.find('[data-testid="own-sounds-unavailable"]').exists()).toBe(false);
    expect(w.find('[data-testid="own-sounds-empty"]').exists()).toBe(false);
    expect(w.get('[data-testid="own-sounds-load-failed"]').text()).toContain(c.loadFailed);
    expect(w.find('[data-testid="own-sounds-add"]').exists()).toBe(true);
    fail = null;
    await w.get('[data-testid="own-sounds-retry"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="own-sounds-load-failed"]').exists()).toBe(false);
    expect(rows(w)).toHaveLength(1);
  });

  it('in the browser an I/O failure of the list is a retry too, not "unavailable"', async () => {
    const w = await mountIt({
      list: async () => { throw new SoundLibraryError('io'); },
      read: async () => null, add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {},
    });
    expect(w.find('[data-testid="own-sounds-unavailable"]').exists()).toBe(false);
    expect(w.find('[data-testid="own-sounds-load-failed"]').exists()).toBe(true);
    expect(w.find('[data-testid="own-sounds-add"]').exists()).toBe(true);
  });

  it('reloads when another tab changes the library', async () => {
    const w = await mountIt();
    await seed(1);
    // seed() went through the wrapped library? No: straight to the store's library. Announce by hand.
    const wrapped = await (await import('@/audio/library')).getSoundLibrary();
    await wrapped.remove('ffffffffffffffff');
    await flushPromises();
    expect(rows(w)).toHaveLength(1);
  });
});
