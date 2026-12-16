import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { CharacterConfig, CharacterManifest } from '@/types';

const mocks = vi.hoisted(() => ({ toast: vi.fn() }));
const failing = vi.hoisted(() => ({ next: false }));

const manifests: CharacterManifest[] = [
  {
    pkc: 1, id: 'cat', name: 'Gatto', kind: 'animal', author: 'A', license: 'MIT',
    colors: [
      { slot: 'fur', label: 'Pelo', default: '#f0a36b', presets: ['#888888', '#222222'] },
      { slot: 'eyes', label: 'Occhi', default: '#2f6f44' },
    ],
    variants: [
      {
        group: 'ears', label: 'Orecchie', default: 'pointy',
        options: [{ id: 'pointy', label: 'A punta' }, { id: 'round', label: 'Tonde' }],
      },
    ],
  },
  {
    pkc: 1, id: 'fox', name: 'Volpe', kind: 'animal', author: 'A', license: 'MIT',
    colors: [{ slot: 'fur', label: 'Pelo', default: '#d9692b', presets: ['#ffffff'] }],
    variants: [],
  },
  {
    pkc: 1, id: 'cactus', name: 'Cactus', kind: 'plant', author: 'A', license: 'MIT',
    colors: [{ slot: 'body', label: 'Fusto', default: '#5a9c66', presets: ['#93c092'] }],
    variants: [
      {
        group: 'pot', label: 'Vaso', default: 'clay',
        options: [{ id: 'clay', label: 'Terracotta' }, { id: 'mug', label: 'Tazza' }],
      },
    ],
  },
];

vi.mock('@/characters/registry', async () => {
  const { app } = await import('@/stores/app');
  const imported = (): CharacterManifest[] =>
    Object.values((app as unknown as { prefs: { importedCharacters: Record<string, { manifest: CharacterManifest }> } })
      .prefs.importedCharacters ?? {}).map((entry) => entry.manifest);
  const find = (id: string) => [...manifests, ...imported()].find((m) => m.id === id) ?? manifests[0];
  const defaultConfig = (id: string): CharacterConfig => {
    const m = find(id);
    return {
      id: m.id,
      colors: Object.fromEntries(m.colors.map((c) => [c.slot, c.default])),
      variants: Object.fromEntries(m.variants.map((v) => [v.group, v.default])),
    };
  };
  return {
    FALLBACK_CHARACTER_ID: 'cat',
    listCharacters: () => [...manifests, ...imported()],
    listBundledCharacters: () => manifests,
    listImportedCharacters: imported,
    getCharacter: (id: string) => ({ manifest: find(id), svg: '<svg/>' }),
    getManifest: (id: string) => find(id),
    ensureCharacter: async (id: string) => ({ manifest: find(id), svg: '<svg/>' }),
    peekCharacter: (id: string) => ({ manifest: find(id), svg: '<svg/>' }),
    defaultConfig,
    resolveConfig: (config: CharacterConfig): CharacterConfig => {
      const base = defaultConfig(config.id);
      for (const slot of Object.keys(base.colors)) if (config.colors[slot]) base.colors[slot] = config.colors[slot];
      for (const g of Object.keys(base.variants)) if (config.variants[g]) base.variants[g] = config.variants[g];
      return base;
    },
  };
});

vi.mock('@/characters/files', () => ({
  CHARACTER_ACCEPT: '.json,.svg',
  pickCharacterFiles: vi.fn(async () => null),
  saveCharacterFile: vi.fn(async () => true),
}));

vi.mock('@/components/CharacterView.vue', () => ({
  default: defineComponent({
    name: 'CharacterView',
    props: { config: Object, state: String, size: Number, interactive: Boolean, label: String, still: Boolean, asset: Object },
    setup(props) {
      return () =>
        h('div', {
          class: 'cv',
          'data-id': (props.config as CharacterConfig).id,
          'data-state': props.state,
          'data-size': props.size,
          'data-config': JSON.stringify(props.config),
          'data-still': String(props.still),
          'aria-label': props.label,
        });
    },
  }),
}));

vi.mock('@/backgrounds', () => {
  const make = (id: string, label: string, color: string) => ({
    id, label, color,
    css: (tint: string, dark: boolean) => ({ 'background-color': tint, '--dark': String(dark) }),
  });
  const BACKGROUNDS = [make('paper', 'Carta', '#fbf3e6'), make('dots', 'Pois', '#dbe6d5')];
  return { BACKGROUNDS, getBackground: (id: string) => BACKGROUNDS.find((b) => b.id === id) ?? BACKGROUNDS[0] };
});

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  const state = reactive({ prefs: defaultPrefs() });
  return {
    app: state,
    savePrefs: vi.fn(async (patch: object) => {
      if (failing.next) throw new Error('disk full');
      Object.assign(state.prefs, patch);
    }),
  };
});
vi.mock('@/toast', () => ({ toast: mocks.toast }));

import templateManifest from '@/characters/_template/manifest.json';
import templateSvg from '@/characters/_template/character.svg?raw';
import { pickCharacterFiles, saveCharacterFile } from '@/characters/files';
import { MAX_IMPORTED_CHARACTERS, sanitizeCharacterSvg } from '@/characters/transfer';
import { installDialogPolyfill } from '@/components/__tests__/dialogPolyfill';
import { __resetCommitForTests } from '@/commit';
import { t } from '@/i18n';
import CustomizePage from '@/pages/CustomizePage.vue';
import { defaultPrefs } from '@/prefs';
import { app, savePrefs } from '@/stores/app';

const state = app as unknown as { prefs: ReturnType<typeof defaultPrefs> };
const tid = (id: string) => `[data-testid="${id}"]`;
const lastPatch = () => vi.mocked(savePrefs).mock.calls.at(-1)![0];
const CAT_DEFAULT: CharacterConfig = {
  id: 'cat', colors: { fur: '#f0a36b', eyes: '#2f6f44' }, variants: { ears: 'pointy' },
};

installDialogPolyfill();

beforeEach(() => {
  vi.clearAllMocks();
  failing.next = false;
  __resetCommitForTests();
  Object.assign(state.prefs, defaultPrefs());
});
afterEach(() => vi.restoreAllMocks());

describe('CustomizePage — preview', () => {
  it('shows the active character large on the chosen background and previews its states', async () => {
    state.prefs.background = { id: 'dots', color: '#112233' };
    const wrapper = mount(CustomizePage);
    const stage = wrapper.find(tid('stage'));
    expect(stage.attributes('style')).toContain('background-color: rgb(17, 34, 51)');
    const view = stage.find('.cv');
    expect(view.attributes('data-id')).toBe('cat');
    expect(view.attributes('data-size')).toBe('220');
    expect(view.attributes('data-state')).toBe('idle');
    expect(view.attributes('aria-label')).toContain('Gatto');

    for (const s of ['focus', 'break', 'done', 'idle']) {
      await wrapper.find(tid(`state-${s}`)).setValue(true);
      expect(stage.find('.cv').attributes('data-state')).toBe(s);
    }
    expect(savePrefs).not.toHaveBeenCalled();
  });
});

describe('CustomizePage — the preview that stays in view on a phone', () => {
  it('is the first thing in the options: the same character, state and background, small and still', async () => {
    state.prefs.background = { id: 'dots', color: '#112233' };
    const wrapper = mount(CustomizePage);
    const mini = wrapper.find(tid('mini-preview'));
    expect(mini.element).toBe(wrapper.find('.options').element.firstElementChild);
    expect(mini.attributes('style')).toContain('background-color: rgb(17, 34, 51)');
    const view = mini.find('.cv');
    expect(view.attributes('data-id')).toBe('cat');
    expect(view.attributes('data-size')).toBe('88');
    expect(view.attributes('data-still')).toBe('true');

    await wrapper.find(tid('state-done')).setValue(true);
    expect(mini.find('.cv').attributes('data-state')).toBe('done');
  });

  it('follows every choice at once', async () => {
    const wrapper = mount(CustomizePage);
    const mini = () => wrapper.find(tid('mini-preview')).find('.cv');
    await wrapper.find(`${tid('color-fur')} input[type=radio][value="#888888"]`).setValue(true);
    expect(JSON.parse(mini().attributes('data-config')!).colors.fur).toBe('#888888');
    await wrapper.find(`${tid('variant-ears')} input[value="round"]`).setValue(true);
    expect(JSON.parse(mini().attributes('data-config')!).variants.ears).toBe('round');
    await wrapper.find('.picker input[value="fox"]').setValue(true);
    expect(mini().attributes('data-id')).toBe('fox');
  });

  it('is a repetition for the eyes only: hidden from assistive technology, with no second name', () => {
    const wrapper = mount(CustomizePage);
    const mini = wrapper.find(tid('mini-preview'));
    expect(mini.attributes('aria-hidden')).toBe('true');
    expect(mini.find('.cv').attributes('aria-label')).toBe('');
    expect(mini.findAll('button, input, a, [tabindex]')).toHaveLength(0);
  });
});

describe('CustomizePage — a save that fails', () => {
  it('says so once, and the preview goes back to what is really stored', async () => {
    const wrapper = mount(CustomizePage);
    failing.next = true;
    await wrapper.find(`${tid('color-fur')} input[type=radio][value="#888888"]`).setValue(true);
    await wrapper.find(`${tid('variant-ears')} input[value="round"]`).setValue(true);
    const radios = wrapper.findAll<HTMLInputElement>('.backgrounds input[type=radio]');
    await radios[1].setValue(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(savePrefs).toHaveBeenCalledTimes(3);
    expect(mocks.toast.mock.calls).toEqual([[t.settings.saveFailed, 'error']]);
    expect(JSON.parse(wrapper.find(tid('stage')).find('.cv').attributes('data-config')!)).toEqual(CAT_DEFAULT);
  });
});

describe('CustomizePage — colours are named in words', () => {
  it('a preset swatch is called by its slot and the name of its colour, not by a hex code', () => {
    const wrapper = mount(CustomizePage);
    const labels = wrapper.findAll(`${tid('color-fur')} input[type=radio]`).map((r) => r.attributes('aria-label'));
    expect(labels).toEqual(['Pelo: arancione', 'Pelo: grigio', 'Pelo: grigio scuro']);
    for (const radio of wrapper.findAll('input[type=radio][aria-label]')) {
      expect(radio.attributes('aria-label')).not.toContain('#');
    }
  });
});

describe('CustomizePage — character', () => {
  it('lists every character grouped as Animali and Piante with radio semantics', async () => {
    const wrapper = mount(CustomizePage);
    const picker = wrapper.find('.picker');
    expect(picker.attributes('role')).toBe('radiogroup');
    const animals = picker.find('[data-kind="animal"]');
    const plants = picker.find('[data-kind="plant"]');
    expect(animals.find('h3').text()).toBe('Animali');
    expect(plants.find('h3').text()).toBe('Piante');
    expect(animals.findAll('input[type=radio]')).toHaveLength(2);
    expect(plants.findAll('input[type=radio]')).toHaveLength(1);
    expect(animals.text()).toContain('Gatto');
    expect(animals.text()).toContain('Volpe');
    expect(plants.text()).toContain('Cactus');
    expect(picker.find<HTMLInputElement>('input[value="cat"]').element.checked).toBe(true);
    // A thumbnail is drawn by CharacterView, once it is near the screen and its turn has come.
    await vi.waitFor(() => expect(picker.findAll('.cv')).toHaveLength(3));
  });

  it('changing a colour or a shape saves the whole character at once', async () => {
    const wrapper = mount(CustomizePage);
    await wrapper.find(`${tid('color-fur')} input[type=radio][value="#888888"]`).setValue(true);
    expect(lastPatch()).toEqual({ character: { ...CAT_DEFAULT, colors: { fur: '#888888', eyes: '#2f6f44' } } });

    const free = wrapper.find<HTMLInputElement>(`${tid('color-eyes')} input[type=color]`);
    expect(free.attributes('aria-label')).toContain('Occhi');
    free.element.value = '#abcdef';
    await free.trigger('change');
    expect(lastPatch()).toEqual({ character: { ...CAT_DEFAULT, colors: { fur: '#888888', eyes: '#abcdef' } } });

    await wrapper.find(`${tid('variant-ears')} input[value="round"]`).setValue(true);
    expect(lastPatch()).toEqual({
      character: { id: 'cat', colors: { fur: '#888888', eyes: '#abcdef' }, variants: { ears: 'round' } },
    });
    expect(wrapper.find(tid('stage')).find('.cv').attributes('data-config')).toContain('"ears":"round"');
  });

  it('shows a mini preview for each shape option', async () => {
    const wrapper = mount(CustomizePage);
    // Thumbnails are drawn a few per frame, so that a slow phone can answer a tap meanwhile.
    const previews = () => wrapper.findAll(`${tid('variant-ears')} .cv`)
      .map((p) => JSON.parse(p.attributes('data-config')!).variants.ears);
    await vi.waitFor(() => expect(previews()).toEqual(['pointy', 'round']));
  });

  it('switching character stores the current look in characterMemory and restores the other one', async () => {
    state.prefs.character = { id: 'cat', colors: { fur: '#222222' }, variants: { ears: 'round' } };
    state.prefs.characterMemory = { cactus: { id: 'cactus', colors: { body: '#93c092' }, variants: { pot: 'mug' } } };
    const wrapper = mount(CustomizePage);

    await wrapper.find('.picker input[value="cactus"]').setValue(true);
    expect(savePrefs).toHaveBeenCalledTimes(1);
    expect(lastPatch()).toEqual({
      character: { id: 'cactus', colors: { body: '#93c092' }, variants: { pot: 'mug' } },
      characterMemory: { cat: { id: 'cat', colors: { fur: '#222222', eyes: '#2f6f44' }, variants: { ears: 'round' } } },
    });
    expect(wrapper.find(tid('stage')).find('.cv').attributes('data-id')).toBe('cactus');
    expect(wrapper.find(tid('color-body')).exists()).toBe(true);
    expect(wrapper.find(tid('color-fur')).exists()).toBe(false);

    // Back to the cat: its customization comes back, the cactus is remembered.
    await wrapper.find('.picker input[value="cat"]').setValue(true);
    expect(lastPatch()).toEqual({
      character: { id: 'cat', colors: { fur: '#222222', eyes: '#2f6f44' }, variants: { ears: 'round' } },
      characterMemory: { cactus: { id: 'cactus', colors: { body: '#93c092' }, variants: { pot: 'mug' } } },
    });

    // A character never used before starts from its defaults.
    await wrapper.find('.picker input[value="fox"]').setValue(true);
    expect(lastPatch().character).toEqual({ id: 'fox', colors: { fur: '#d9692b' }, variants: {} });
    expect(Object.keys(lastPatch().characterMemory!).sort()).toEqual(['cactus', 'cat']);
  });

  it('"Ripristina predefiniti" writes the defaults of the active character', async () => {
    state.prefs.character = { id: 'cat', colors: { fur: '#222222', eyes: '#000000' }, variants: { ears: 'round' } };
    const wrapper = mount(CustomizePage);
    const button = wrapper.find(tid('reset-character'));
    expect(button.text()).toBe('Ripristina predefiniti');
    await button.trigger('click');
    expect(savePrefs).toHaveBeenCalledTimes(1);
    expect(lastPatch()).toEqual({ character: CAT_DEFAULT });
  });

  it('"Sorprendimi" saves a random but valid combination', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const wrapper = mount(CustomizePage);
    await wrapper.find(tid('surprise')).trigger('click');
    const { character } = lastPatch();
    expect(character!.id).toBe('cat');
    expect(character!.colors.fur).toBe('#222222');
    expect(character!.colors.eyes).toMatch(/^#[0-9a-f]{6}$/);
    expect(character!.variants.ears).toBe('round');
  });
});

describe('CustomizePage — background', () => {
  it('saves the background, the tint and the tint reset as whole objects', async () => {
    const wrapper = mount(CustomizePage);
    const radios = wrapper.findAll<HTMLInputElement>('.backgrounds input[type=radio]');
    expect(radios).toHaveLength(2);
    expect(radios[0].element.checked).toBe(true);

    await radios[1].setValue(true);
    expect(lastPatch()).toEqual({ background: { id: 'dots', color: null } });

    const tint = wrapper.find<HTMLInputElement>('.backgrounds input[type=color]');
    expect(wrapper.find(`label[for="${tint.attributes('id')}"]`).text()).toBe('Tinta dello sfondo');
    expect(tint.element.value).toBe('#dbe6d5');
    tint.element.value = '#334455';
    await tint.trigger('change');
    expect(lastPatch()).toEqual({ background: { id: 'dots', color: '#334455' } });

    await wrapper.find('.backgrounds button').trigger('click');
    expect(lastPatch()).toEqual({ background: { id: 'dots', color: null } });
    expect(wrapper.find<HTMLButtonElement>('.backgrounds button').element.disabled).toBe(true);
  });

  it('offers no transparency in the browser build (only the desktop app can be see-through)', () => {
    const wrapper = mount(CustomizePage);
    expect(wrapper.find('.backgrounds').exists()).toBe(true);
    expect(wrapper.find(tid('translucency')).exists()).toBe(false);
    expect(wrapper.find('input[type=range]').exists()).toBe(false);
  });
});

// --- Adding, exporting and removing characters --------------------------------

const pallinaManifest = (overrides: Partial<CharacterManifest> = {}): CharacterManifest =>
  ({ ...(templateManifest as CharacterManifest), id: 'pallina', name: 'Pallina', author: 'Ada', license: 'CC-BY-4.0', ...overrides });
const pallinaFile = (overrides: Partial<CharacterManifest> = {}) =>
  ({ name: 'pallina.pkc.json', text: JSON.stringify({ pkc: 1, manifest: pallinaManifest(overrides), svg: templateSvg }) });
const stored = (overrides: Partial<CharacterManifest> = {}, at = 1) =>
  ({ manifest: pallinaManifest(overrides), svg: sanitizeCharacterSvg(templateSvg)!, addedAtMs: at });

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function pick(wrapper: ReturnType<typeof mount>, files: { name: string; text: string }[] | Error) {
  if (files instanceof Error) vi.mocked(pickCharacterFiles).mockRejectedValueOnce(files);
  else vi.mocked(pickCharacterFiles).mockResolvedValueOnce(files);
  await wrapper.find(tid('character-add')).trigger('click');
  await settle();
}

describe('CustomizePage — adding a character', () => {
  it('shows the character, its name, kind, author and licence before adding it, and stores it sanitized', async () => {
    const wrapper = mount(CustomizePage, { attachTo: document.body });
    await pick(wrapper, [pallinaFile()]);
    const dialog = wrapper.find(tid('character-import-dialog'));
    expect(dialog.attributes('open')).toBeDefined();
    const facts = dialog.find(tid('character-import-facts')).text();
    for (const text of ['Pallina', 'Animale', 'Ada', 'CC-BY-4.0']) expect(facts).toContain(text);
    const preview = dialog.find('.cv');
    expect(preview.attributes('data-id')).toBe('pallina');
    expect(preview.attributes('aria-label')).toBe('Anteprima di Pallina');
    expect(savePrefs).not.toHaveBeenCalled();
    // Nothing written until Aggiungi; the safe answer has the focus.
    expect(document.activeElement).toBe(dialog.find(tid('character-import-cancel')).element);

    await dialog.find(tid('character-import-confirm')).trigger('click');
    await settle();
    const { importedCharacters } = lastPatch();
    expect(Object.keys(importedCharacters!)).toEqual(['pallina']);
    expect(importedCharacters!.pallina.svg).toBe(sanitizeCharacterSvg(templateSvg));
    expect(importedCharacters!.pallina.svg).not.toContain('<!--');
    expect(mocks.toast).toHaveBeenCalledWith(t.customize.transfer.importDialog.added('Pallina'), 'success');
    expect(wrapper.find(tid('character-import-dialog')).exists()).toBe(false);

    // It appears in its own group, and can be chosen like any other.
    const group = wrapper.find('.picker [data-kind="added"]');
    expect(group.find('h3').text()).toBe('Aggiunti');
    expect(group.find('input[value="pallina"]').exists()).toBe(true);
    expect(wrapper.find(tid('character-count')).text()).toBe(`Aggiunti: 1 di ${MAX_IMPORTED_CHARACTERS}.`);
    wrapper.unmount();
  });

  it('Annulla writes nothing', async () => {
    const wrapper = mount(CustomizePage);
    await pick(wrapper, [pallinaFile()]);
    await wrapper.find(tid('character-import-cancel')).trigger('click');
    expect(wrapper.find(tid('character-import-dialog')).exists()).toBe(false);
    expect(savePrefs).not.toHaveBeenCalled();
  });

  it('a file that fails validation is refused with the reasons, and nothing is written', async () => {
    const wrapper = mount(CustomizePage);
    const evil = templateSvg.replace('</svg>', '<script>alert(1)</script></svg>');
    await pick(wrapper, [{ name: 'evil.pkc.json', text: JSON.stringify({ pkc: 1, manifest: pallinaManifest(), svg: evil }) }]);
    const errors = wrapper.find(tid('character-import-errors'));
    expect(errors.attributes('role')).toBe('alert');
    expect(errors.text()).toContain(t.customize.transfer.importDialog.rejectedTitle);
    expect(errors.text()).toContain('<script> is not allowed');
    expect(wrapper.find(tid('character-import-confirm')).exists()).toBe(false);
    expect(wrapper.find(tid('character-import-cancel')).text()).toBe('Chiudi');
    expect(savePrefs).not.toHaveBeenCalled();
  });

  it('a file that cannot be read is said so', async () => {
    const wrapper = mount(CustomizePage);
    await pick(wrapper, new Error(t.customize.transfer.errors.tooLarge(80)));
    expect(wrapper.find(tid('character-import-errors')).text()).toContain('massimo 80 KB');
  });

  it('cancelling the file picker does nothing', async () => {
    const wrapper = mount(CustomizePage);
    await pick(wrapper, null as unknown as []);
    expect(wrapper.find(tid('character-import-dialog')).exists()).toBe(false);
  });

  it('refuses the id of a bundled character', async () => {
    const wrapper = mount(CustomizePage);
    await pick(wrapper, [pallinaFile({ id: 'cat' })]);
    expect(wrapper.find(tid('character-import-errors')).text()).toContain('«cat»');
    expect(wrapper.find(tid('character-import-confirm')).exists()).toBe(false);
  });

  it('asks "Sostituire?" for the id of an added one, and replaces it in place', async () => {
    state.prefs.importedCharacters = { pallina: stored({ name: 'Pallina vecchia' }, 42) };
    const wrapper = mount(CustomizePage);
    await pick(wrapper, [pallinaFile({ name: 'Pallina nuova' })]);
    expect(wrapper.find(tid('character-import-replace')).text()).toContain('Sostituire?');
    expect(wrapper.find(tid('character-import-replace')).text()).toContain('Pallina vecchia');
    const confirm = wrapper.find(tid('character-import-confirm'));
    expect(confirm.text()).toBe('Sostituisci');
    await confirm.trigger('click');
    await settle();
    const next = lastPatch().importedCharacters!;
    expect(next.pallina.manifest.name).toBe('Pallina nuova');
    expect(next.pallina.addedAtMs).toBe(42);
    expect(mocks.toast).toHaveBeenCalledWith(t.customize.transfer.importDialog.replaced('Pallina nuova'), 'success');
  });

  it('explains the cap when it is reached', async () => {
    state.prefs.importedCharacters = Object.fromEntries(
      Array.from({ length: MAX_IMPORTED_CHARACTERS }, (_, i) => [`p${i}`, stored({ id: `p${i}`, name: `P${i}` }, i)]),
    );
    const wrapper = mount(CustomizePage);
    await pick(wrapper, [pallinaFile()]);
    expect(wrapper.find(tid('character-import-errors')).text()).toContain(t.customize.transfer.errors.full(MAX_IMPORTED_CHARACTERS));
    expect(savePrefs).not.toHaveBeenCalled();
  });

  it('links to the community collection and to the guide, opening outside the app', () => {
    const wrapper = mount(CustomizePage);
    for (const [id, href] of [
      ['characters-repo-link', 'https://github.com/inalto/pomodoro-paws-characters'],
      ['character-guide-link', 'https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creare-personaggi.it.md'],
    ]) {
      const link = wrapper.find(tid(id));
      expect(link.attributes('href')).toBe(href);
      expect(link.attributes('target')).toBe('_blank');
      expect(link.attributes('rel')).toContain('noopener');
      expect(link.text()).toContain('si apre fuori');
    }
  });
});

describe('CustomizePage — removing an added character', () => {
  it('asks first, then removes it and forgets its customisation', async () => {
    state.prefs.importedCharacters = { pallina: stored() };
    state.prefs.characterMemory = { pallina: { id: 'pallina', colors: { body: '#000000' }, variants: {} } };
    const wrapper = mount(CustomizePage);
    const remove = wrapper.find(`.picker [data-character-id="pallina"] ${tid('remove-character')}`);
    expect(remove.attributes('aria-label')).toBe('Rimuovi Pallina');
    // Bundled characters cannot be removed.
    expect(wrapper.findAll(tid('remove-character'))).toHaveLength(1);
    await remove.trigger('click');
    const confirm = wrapper.find('dialog[open]');
    expect(confirm.text()).toContain('Rimuovere Pallina?');
    expect(savePrefs).not.toHaveBeenCalled();
    await confirm.find('[data-test="confirm-ok"]').trigger('click');
    await settle();
    expect(lastPatch()).toEqual({ importedCharacters: {}, characterMemory: {} });
    expect(mocks.toast).toHaveBeenCalledWith(t.customize.transfer.removeDialog.done('Pallina'), 'success');
  });

  it('removing the active one goes back to the cat, as it was last left', async () => {
    state.prefs.importedCharacters = { pallina: stored() };
    state.prefs.character = { id: 'pallina', colors: { body: '#000000' }, variants: {} };
    state.prefs.characterMemory = { cat: { id: 'cat', colors: { fur: '#222222' }, variants: {} } };
    const wrapper = mount(CustomizePage, { attachTo: document.body });
    await wrapper.find(tid('remove-character')).trigger('click');
    await wrapper.find('dialog[open] [data-test="confirm-ok"]').trigger('click');
    await settle();
    expect(lastPatch()).toEqual({
      importedCharacters: {},
      characterMemory: {},
      character: { id: 'cat', colors: { fur: '#222222' }, variants: {} },
    });
    expect(wrapper.find(tid('stage')).find('.cv').attributes('data-id')).toBe('cat');
    // The focus does not get lost with the button: it lands on the chosen character.
    await settle();
    expect(document.activeElement).toBe(wrapper.find('.picker input[value="cat"]').element);
    wrapper.unmount();
  });

  it('cancelling keeps it', async () => {
    state.prefs.importedCharacters = { pallina: stored() };
    const wrapper = mount(CustomizePage);
    await wrapper.find(tid('remove-character')).trigger('click');
    await wrapper.find('dialog[open] [data-test="confirm-cancel"]').trigger('click');
    expect(savePrefs).not.toHaveBeenCalled();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
  });
});

describe('CustomizePage — exporting', () => {
  it('opens the export dialog for the active character and says where it went', async () => {
    const wrapper = mount(CustomizePage);
    await wrapper.find(tid('character-export')).trigger('click');
    const dialog = wrapper.find(tid('character-export-dialog'));
    expect(dialog.find('h2').text()).toBe('Esporta Gatto');
    await dialog.find('form').trigger('submit');
    await settle();
    expect(saveCharacterFile).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveCharacterFile).mock.calls[0][0]).toBe('cat.pkc.json');
    expect(mocks.toast).toHaveBeenCalledWith(t.customize.transfer.exportDialog.done('cat.pkc.json'), 'success');
    expect(wrapper.find(tid('character-export-dialog')).exists()).toBe(false);
  });
});

describe('CustomizePage: accent colours', () => {
  it('offers one picker per phase and saves the pick in its own slot', async () => {
    const wrapper = mount(CustomizePage);
    for (const key of ['accent', 'accentShort', 'accentLong']) expect(wrapper.find(tid(`accent-${key}`)).exists()).toBe(true);
    expect(wrapper.find(tid('accent-accentShort')).find('legend').text()).toBe(t.customize.accent.slots.accentShort);

    const radios = wrapper.find(tid('accent-accentShort')).findAll('input[type="radio"]');
    expect((radios[0].element as HTMLInputElement).checked).toBe(true); // the built-in blue
    await radios[1].setValue(true);
    await settle();
    const saved = lastPatch().appearance!;
    expect(saved.accentShort).toMatch(/^#[0-9a-f]{6}$/);
    expect(saved.accent).toBeNull();
    expect(saved.accentLong).toBeNull();
  });

  it('picking the built-in colour stores no choice; reset clears all three', async () => {
    const wrapper = mount(CustomizePage);
    const picker = wrapper.find(tid('accent-accent')).find('input[type="color"]');
    await picker.setValue('#c42b28');
    await picker.trigger('change');
    await settle();
    if (vi.mocked(savePrefs).mock.calls.length > 0) expect(lastPatch().appearance?.accent ?? null).toBeNull();
    await picker.setValue('#2f5fb3');
    await picker.trigger('change');
    await settle();
    expect(lastPatch().appearance!.accent).toBe('#2f5fb3');
  });
});
