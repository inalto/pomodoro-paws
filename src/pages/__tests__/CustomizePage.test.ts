import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { CharacterConfig, CharacterManifest } from '@/types';

const mocks = vi.hoisted(() => ({ toast: vi.fn() }));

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

vi.mock('@/characters/registry', () => {
  const find = (id: string) => manifests.find((m) => m.id === id) ?? manifests[0];
  const defaultConfig = (id: string): CharacterConfig => {
    const m = find(id);
    return {
      id: m.id,
      colors: Object.fromEntries(m.colors.map((c) => [c.slot, c.default])),
      variants: Object.fromEntries(m.variants.map((v) => [v.group, v.default])),
    };
  };
  return {
    listCharacters: () => manifests,
    getCharacter: (id: string) => ({ manifest: find(id), svg: '<svg/>' }),
    defaultConfig,
    resolveConfig: (config: CharacterConfig): CharacterConfig => {
      const base = defaultConfig(config.id);
      for (const slot of Object.keys(base.colors)) if (config.colors[slot]) base.colors[slot] = config.colors[slot];
      for (const g of Object.keys(base.variants)) if (config.variants[g]) base.variants[g] = config.variants[g];
      return base;
    },
  };
});

vi.mock('@/components/CharacterView.vue', () => ({
  default: defineComponent({
    name: 'CharacterView',
    props: { config: Object, state: String, size: Number, interactive: Boolean, label: String },
    setup(props) {
      return () =>
        h('div', {
          class: 'cv',
          'data-id': (props.config as CharacterConfig).id,
          'data-state': props.state,
          'data-size': props.size,
          'data-config': JSON.stringify(props.config),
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
    savePrefs: vi.fn(async (patch: object) => { Object.assign(state.prefs, patch); }),
  };
});
vi.mock('@/toast', () => ({ toast: mocks.toast }));

import CustomizePage from '@/pages/CustomizePage.vue';
import { defaultPrefs } from '@/prefs';
import { app, savePrefs } from '@/stores/app';

const state = app as unknown as { prefs: ReturnType<typeof defaultPrefs> };
const tid = (id: string) => `[data-testid="${id}"]`;
const lastPatch = () => vi.mocked(savePrefs).mock.calls.at(-1)![0];
const CAT_DEFAULT: CharacterConfig = {
  id: 'cat', colors: { fur: '#f0a36b', eyes: '#2f6f44' }, variants: { ears: 'pointy' },
};

beforeEach(() => {
  vi.clearAllMocks();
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

describe('CustomizePage — character', () => {
  it('lists every character grouped as Animali and Piante with radio semantics', () => {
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
    expect(picker.findAll('.cv')).toHaveLength(3);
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

  it('shows a mini preview for each shape option', () => {
    const wrapper = mount(CustomizePage);
    const previews = wrapper.findAll(`${tid('variant-ears')} .cv`);
    expect(previews.map((p) => JSON.parse(p.attributes('data-config')!).variants.ears)).toEqual(['pointy', 'round']);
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
});
