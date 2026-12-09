// The dialogs of "Aggiungi personaggio" and "Esporta personaggio", with the real engine drawing
// the preview and the real bundled characters being exported.
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import templateManifest from '@/characters/_template/manifest.json';
import templateSvg from '@/characters/_template/character.svg?raw';
import { getCharacter } from '@/characters/registry';
import { readCharacterFiles, type CheckResult } from '@/characters/transfer';
import CharacterExportDialog from '@/components/CharacterExportDialog.vue';
import CharacterImportDialog from '@/components/CharacterImportDialog.vue';
import { t } from '@/i18n';
import type { CharacterConfig, CharacterManifest } from '@/types';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.replaceChildren();
});

const tid = (id: string) => `[data-testid="${id}"]`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const manifest = (overrides: Partial<CharacterManifest> = {}): CharacterManifest =>
  ({ ...(templateManifest as CharacterManifest), id: 'pallina', name: 'Pallina', ...overrides });
const read = (m: CharacterManifest = manifest(), svg = templateSvg): CheckResult =>
  readCharacterFiles([{ name: 'pallina.pkc.json', text: JSON.stringify({ pkc: 1, manifest: m, svg }) }]);

describe('CharacterImportDialog', () => {
  function open(result: CheckResult | null, added = {}) {
    const wrapper = mount(CharacterImportDialog, { props: { open: true, result, added }, attachTo: document.body });
    wrappers.push(wrapper);
    return wrapper;
  }

  it('draws the character from its own (sanitized) artwork, before it is in the registry', async () => {
    const wrapper = open(read());
    await nextTick();
    const view = wrapper.find('[data-character]');
    expect(view.attributes('data-character')).toBe('pallina');
    expect(view.attributes('role')).toBe('img');
    expect(view.attributes('aria-label')).toBe('Anteprima di Pallina');
    expect(view.find('svg[data-pk="1"]').exists()).toBe(true);
    // The registry knows nothing about it yet: it would have drawn the cat.
    expect(getCharacter('pallina').manifest.id).toBe('cat');
  });

  it('is a labelled modal with the facts and Aggiungi / Annulla', async () => {
    const wrapper = open(read(manifest({ kind: 'plant', author: 'Bea', license: 'CC0-1.0' })));
    await nextTick();
    const dialog = wrapper.find('dialog');
    expect(dialog.attributes('open')).toBeDefined();
    const title = wrapper.find(`#${dialog.attributes('aria-labelledby')}`);
    expect(title.text()).toBe(t.customize.transfer.importDialog.title);
    const facts = wrapper.find(tid('character-import-facts'));
    expect(facts.findAll('dt').map((d) => d.text())).toEqual(['Nome', 'Tipo', 'Autore', 'Licenza']);
    expect(facts.findAll('dd').map((d) => d.text())).toEqual(['Pallina', 'Pianta', 'Bea', 'CC0-1.0']);
    expect(wrapper.find(tid('character-import-confirm')).text()).toBe('Aggiungi');
    expect(wrapper.find(tid('character-import-cancel')).text()).toBe('Annulla');
  });

  it('emits the checked character on Aggiungi, and closes on Esc or Annulla', async () => {
    const result = read();
    const wrapper = open(result);
    await nextTick();
    await wrapper.find(tid('character-import-confirm')).trigger('click');
    expect(wrapper.emitted('add')).toEqual([[result.ok ? result.character : null]]);
    await wrapper.find('dialog').trigger('cancel');
    await wrapper.find(tid('character-import-cancel')).trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('shows the reasons of a refusal as an alert, and offers no way to add', async () => {
    const wrapper = open(read(manifest(), templateSvg.replace('<svg ', '<svg onload="alert(1)" ')));
    await nextTick();
    const alert = wrapper.find('[role="alert"]');
    expect(alert.text()).toContain(t.customize.transfer.importDialog.rejectedTitle);
    expect(alert.text()).toContain(t.customize.transfer.errors.invalid);
    expect(alert.text()).toContain('onload');
    expect(wrapper.find(tid('character-import-confirm')).exists()).toBe(false);
    expect(wrapper.find('svg').exists()).toBe(false);
  });

  it('says it is reading while there is no result yet', () => {
    const wrapper = open(null);
    expect(wrapper.find('[role="status"]').text()).toBe(t.customize.transfer.reading);
  });
});

describe('CharacterExportDialog', () => {
  const cat = getCharacter('cat');
  const fancy: CharacterConfig = {
    id: 'cat',
    colors: Object.fromEntries(cat.manifest.colors.map((c) => [c.slot, '#336699'])),
    variants: Object.fromEntries(cat.manifest.variants.map((v) => [v.group, v.options[v.options.length - 1].id])),
  };

  function open(props: Partial<{ bundled: boolean; config: CharacterConfig; save: (f: string, x: string) => Promise<boolean> }> = {}) {
    const save = props.save ?? vi.fn(async () => true);
    const wrapper = mount(CharacterExportDialog, {
      props: { open: true, asset: cat, config: fancy, bundled: true, ...props, save },
      attachTo: document.body,
    });
    wrappers.push(wrapper);
    return { wrapper, save: save as ReturnType<typeof vi.fn> };
  }

  it('exports the original as it is: <id>.pkc.json, which reads back as the same character', async () => {
    const { wrapper, save } = open();
    await nextTick();
    expect(wrapper.find<HTMLInputElement>(tid('export-original')).element.checked).toBe(true);
    expect(wrapper.find(tid('export-file-name')).text()).toBe('File: cat.pkc.json');
    await wrapper.find('form').trigger('submit');
    await settle();
    const [fileName, text] = save.mock.calls[0] as [string, string];
    expect(fileName).toBe('cat.pkc.json');
    const again = readCharacterFiles([{ name: fileName, text }]);
    expect(again.ok && again.character.manifest).toEqual(cat.manifest);
    expect(wrapper.emitted('exported')).toEqual([['cat.pkc.json']]);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('with my customisations: a new id the user can edit, checked as typed; author and licence kept', async () => {
    const { wrapper, save } = open();
    await nextTick();
    await wrapper.find(tid('export-custom')).setValue(true);
    const id = wrapper.find<HTMLInputElement>(tid('export-id'));
    const name = wrapper.find<HTMLInputElement>(tid('export-name'));
    expect(id.element.value).toBe('cat-mio');
    expect(name.element.value).toBe('Gatto su misura');
    expect(wrapper.find(`label[for="${id.attributes('id')}"]`).text()).toBe('Identificativo');
    expect(wrapper.text()).toContain(cat.manifest.author);
    expect(wrapper.text()).toContain(cat.manifest.license);

    // The id of a bundled character, or a malformed one, is refused before anything is written.
    await id.setValue('cat');
    expect(wrapper.find(tid('export-id-error')).text()).toBe(t.customize.transfer.errors.idBundled);
    expect(id.attributes('aria-invalid')).toBe('true');
    expect(id.attributes('aria-describedby')).toContain(wrapper.find(tid('export-id-error')).attributes('id'));
    expect(wrapper.find<HTMLButtonElement>(tid('export-confirm')).element.disabled).toBe(true);
    await id.setValue('Gatto Mio');
    expect(wrapper.find(tid('export-id-error')).text()).toBe(t.customize.transfer.errors.idFormat);

    await id.setValue('micio-blu');
    await name.setValue('Micio blu');
    expect(wrapper.find(tid('export-id-error')).exists()).toBe(false);
    expect(wrapper.find(tid('export-file-name')).text()).toBe('File: micio-blu.pkc.json');
    await wrapper.find('form').trigger('submit');
    await settle();
    const [fileName, text] = save.mock.calls[0] as [string, string];
    expect(fileName).toBe('micio-blu.pkc.json');
    const again = readCharacterFiles([{ name: fileName, text }]);
    if (!again.ok) throw new Error(again.errors.join('\n'));
    expect(again.character.manifest.id).toBe('micio-blu');
    expect(again.character.manifest.name).toBe('Micio blu');
    expect(again.character.manifest.author).toBe(cat.manifest.author);
    expect(again.character.manifest.license).toBe(cat.manifest.license);
    expect(Object.fromEntries(again.character.manifest.colors.map((c) => [c.slot, c.default]))).toEqual(fancy.colors);
    expect(Object.fromEntries(again.character.manifest.variants.map((v) => [v.group, v.default]))).toEqual(fancy.variants);
  });

  it('an added character keeps its id (re-adding it replaces it) and its name is suggested as it is', async () => {
    const pallina = read();
    if (!pallina.ok) throw new Error('fixture');
    const { wrapper } = open({ bundled: false, config: { id: 'pallina', colors: { body: '#000000' }, variants: {} } });
    await wrapper.setProps({ asset: pallina.character });
    await wrapper.find(tid('export-custom')).setValue(true);
    expect(wrapper.find(tid('export-id')).exists()).toBe(false);
    expect(wrapper.find(tid('export-file-name')).text()).toBe('File: pallina.pkc.json');
  });

  it('a name is required for a customised copy', async () => {
    const { wrapper } = open();
    await nextTick();
    await wrapper.find(tid('export-custom')).setValue(true);
    await wrapper.find(tid('export-name')).setValue('   ');
    expect(wrapper.text()).toContain(t.customize.transfer.errors.nameRequired);
    expect(wrapper.find<HTMLButtonElement>(tid('export-confirm')).element.disabled).toBe(true);
  });

  it('a save the user cancels closes nothing and says nothing; a failing one is shown', async () => {
    const cancelled = open({ save: vi.fn(async () => false) });
    await nextTick();
    await cancelled.wrapper.find('form').trigger('submit');
    await settle();
    expect(cancelled.wrapper.emitted('exported')).toBeUndefined();
    expect(cancelled.wrapper.emitted('close')).toBeUndefined();

    const failing = open({ save: vi.fn(async () => { throw new Error('Disco pieno'); }) });
    await nextTick();
    await failing.wrapper.find('form').trigger('submit');
    await settle();
    expect(failing.wrapper.find('[role="alert"]').text()).toContain('Disco pieno');
  });
});
