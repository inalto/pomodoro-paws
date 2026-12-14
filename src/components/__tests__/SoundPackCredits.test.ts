// The sound pack's author and licence (docs/custom-sounds-plan.md, §12): the export form, what the
// import says about the pack, and the link to the community's collection.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSoundLibraryForTests, type SoundLibrary } from '@/audio/library';
import { createRecordLibrary, memoryRecordStore } from '@/audio/library-idb';
import { COMMUNITY_SOUNDS_URL, encodePack } from '@/audio/pack';
import { encodeWav, SOUND_RATE } from '@/audio/process';
import { t } from '@/i18n';
import SoundPack from '../SoundPack.vue';

const c = t.settings.sound.custom;

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  pickPackFile: vi.fn(),
  savePackFile: vi.fn(async (_name: string, _text: string) => true),
}));
vi.mock('@/toast', () => ({ toast: mocks.toast }));
vi.mock('@/audio/sound-files', () => ({ pickPackFile: mocks.pickPackFile, savePackFile: mocks.savePackFile }));

let library: SoundLibrary;
let wrapper: VueWrapper | null = null;

async function mountIt(count = 1): Promise<VueWrapper> {
  wrapper = mount(SoundPack, { props: { count }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

const toasts = () => mocks.toast.mock.calls.map(([message, kind]) => [message, kind]);
const saved = (): Record<string, unknown> => JSON.parse(mocks.savePackFile.mock.calls[0][1]) as Record<string, unknown>;
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await flushPromises();
}

beforeEach(async () => {
  let clock = 1;
  library = createRecordLibrary(memoryRecordStore(), { now: () => clock++, persist: async () => true });
  await library.add(encodeWav(new Float32Array(SOUND_RATE / 2).fill(0.1)), { name: 'Uno', gain: 1 });
  setSoundLibraryForTests(library);
  mocks.toast.mockClear();
  mocks.savePackFile.mockClear();
  mocks.pickPackFile.mockReset();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  setSoundLibraryForTests(null);
});

describe('exporting with credits', () => {
  it('an author and the box: the file names both', async () => {
    const w = await mountIt();
    await w.get('[data-testid="sound-pack-author"]').setValue('  Ada ‮ Lovelace ');
    await w.get('[data-testid="sound-pack-license"]').setValue(true);
    await w.get('[data-testid="sound-pack-export"]').trigger('click');
    await settle();
    expect(saved()).toMatchObject({ pks: 1, author: 'Ada Lovelace', license: 'CC-BY-4.0' });
    expect(toasts()).toEqual([[c.packExported(1), 'success']]);
  });

  it('the box without an author: a message, the focus on the field, nothing saved', async () => {
    const w = await mountIt();
    const field = w.get('[data-testid="sound-pack-author"]');
    await field.setValue('   ');
    await w.get('[data-testid="sound-pack-license"]').setValue(true);
    await w.get('[data-testid="sound-pack-export"]').trigger('click');
    await settle();
    expect(mocks.savePackFile).not.toHaveBeenCalled();
    expect(toasts()).toEqual([[c.packAuthorNeeded, 'error']]);
    expect(document.activeElement).toBe(field.element);
    // The field says so to a screen reader until a name is typed.
    expect(field.attributes('aria-invalid')).toBe('true');
    await field.setValue('Ada');
    expect(field.attributes('aria-invalid')).toBeUndefined();
  });

  it('an author alone: no licence key', async () => {
    const w = await mountIt();
    await w.get('[data-testid="sound-pack-author"]').setValue('Ada');
    await w.get('[data-testid="sound-pack-export"]').trigger('click');
    await settle();
    expect(saved().author).toBe('Ada');
    expect('license' in saved()).toBe(false);
  });

  it('neither: the pack of 0.1.3', async () => {
    const w = await mountIt();
    await w.get('[data-testid="sound-pack-export"]').trigger('click');
    await settle();
    expect(Object.keys(saved())).toEqual(['pks', 'sounds']);
  });

  it('the field takes 40 characters at most and is described by its hint', async () => {
    const w = await mountIt();
    const field = w.get('[data-testid="sound-pack-author"]');
    expect(field.attributes('maxlength')).toBe('40');
    const hint = document.getElementById(field.attributes('aria-describedby')!);
    expect(hint?.textContent).toBe(c.packAuthorHint);
    const box = w.get('[data-testid="sound-pack-license"]');
    expect(document.getElementById(box.attributes('aria-describedby')!)?.textContent).toBe(c.packLicenseHint);
    expect(w.text()).toContain(c.packLicense);
  });

  it('there is nothing to credit without sounds, and the community link is still there', async () => {
    const w = await mountIt(0);
    expect(w.find('[data-testid="sound-pack-author"]').exists()).toBe(false);
    expect(w.find('[data-testid="sound-pack-license"]').exists()).toBe(false);
    expect(w.find('[data-testid="community-sounds-link"]').exists()).toBe(true);
  });
});

describe('importing a pack that names its author', () => {
  const wav = encodeWav(new Float32Array(SOUND_RATE).fill(0.05));
  const importIt = async (extra: Parameters<typeof encodePack>[1], text?: string): Promise<void> => {
    mocks.pickPackFile.mockResolvedValue({
      name: 'amici.pks.json',
      text: text ?? encodePack([{ name: 'Nuovo', gain: 1, wav }], extra),
    });
    const w = await mountIt();
    await w.get('[data-testid="sound-pack-import"]').trigger('click');
    await vi.waitFor(() => expect(toasts()).toHaveLength(1));
  };

  it('ends the report with who made it and under which licence', async () => {
    await importIt({ author: 'Ada', license: 'CC-BY-4.0' });
    expect(toasts()).toEqual([[
      `${c.packReport({ added: 1, present: 0, discarded: 0, leftOut: 0, failed: null })} Suoni di «Ada», licenza CC BY 4.0.`,
      'success',
    ]]);
  });

  it('says only what the pack says', async () => {
    await importIt({ author: 'Ada' });
    expect(String(toasts()[0][0])).toMatch(/ Suoni di «Ada»\.$/);
  });

  it('a pack without credits is reported as before', async () => {
    await importIt({});
    expect(toasts()).toEqual([['Importazione finita: 1 aggiunto, 0 già presenti, 0 scartati.', 'success']]);
  });

  it('shows another licence, and markup, as plain cleaned text', async () => {
    const text = JSON.stringify({
      pks: 1, author: '<img src=x onerror=alert(1)>', license: 'Tutti i diritti\nriservati',
      sounds: JSON.parse(encodePack([{ name: 'Nuovo', gain: 1, wav }])).sounds,
    });
    await importIt({}, text);
    expect(String(toasts()[0][0])).toMatch(/ Suoni di «<img src=x onerror=alert\(1\)>», licenza Tutti i diritti riservati\.$/);
  });
});

describe('the community link', () => {
  it('opens the collection outside the app: a normal link in a new tab', async () => {
    const w = await mountIt();
    const link = w.get('[data-testid="community-sounds-link"]');
    expect(link.attributes('href')).toBe(COMMUNITY_SOUNDS_URL);
    expect(link.attributes('href')).toBe('https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(link.text()).toContain(c.packCommunityLink);
    expect(link.text()).toContain(c.opensExternally);
  });
});
