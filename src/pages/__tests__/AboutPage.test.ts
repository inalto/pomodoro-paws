import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterManifest } from '@/types';

vi.mock('@/characters/registry', () => ({
  listCharacters: (): CharacterManifest[] => [
    { pkc: 1, id: 'cat', name: 'Gatto', kind: 'animal', author: 'Autrice Uno', license: 'MIT', colors: [], variants: [] },
    { pkc: 1, id: 'cactus', name: 'Cactus', kind: 'plant', author: 'Autore Due', license: 'CC0-1.0', colors: [], variants: [] },
  ],
}));

import { APP_NAME, APP_VERSION, AUTHOR, REPO_URL } from '@/config';
import AboutPage from '@/pages/AboutPage.vue';

const tid = (id: string) => `[data-testid="${id}"]`;

describe('AboutPage', () => {
  it('shows the product name from config and the version', () => {
    const wrapper = mount(AboutPage);
    expect(wrapper.find('h1').text()).toBe(APP_NAME);
    expect(wrapper.text()).toContain(`Versione ${APP_VERSION}`);
  });

  it('credits the original artwork, the author and every character with its licence', () => {
    const wrapper = mount(AboutPage);
    const text = wrapper.text();
    expect(text).toContain(
      'Tutti i personaggi, le illustrazioni e i suoni sono originali, disegnati e sintetizzati per questo progetto. Licenza MIT.',
    );
    expect(text).toContain(AUTHOR);
    const credits = wrapper.findAll(`${tid('character-credits')} li`).map((li) => li.text());
    expect(credits).toEqual(['Gatto — Autrice Uno, licenza MIT', 'Cactus — Autore Due, licenza CC0-1.0']);
  });

  it('lists the open-source libraries with their licences', () => {
    const text = mount(AboutPage).find(tid('libraries')).text();
    for (const name of ['Tauri', 'Vue', 'Vite', 'rusqlite', 'SQLite', 'wasm-bindgen']) expect(text).toContain(name);
    expect(text).toContain('MIT');
    expect(text).toContain('Apache-2.0');
  });

  it('links to the repository in a new context without an opener', () => {
    const link = mount(AboutPage).find(tid('repo-link'));
    expect(link.attributes('href')).toBe(REPO_URL);
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toContain('noopener');
  });

  it('lists the keyboard shortcuts', () => {
    const keys = mount(AboutPage).findAll('kbd').map((k) => k.text());
    // No mini window in this environment (no Tauri, no Picture-in-Picture): M is not offered.
    expect(keys).toEqual(['Spazio', 'R', 'S', '?']);
  });

  it('covers privacy and the UX principles, with one h1 and labelled sections', () => {
    const wrapper = mount(AboutPage);
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.text()).toContain('Nessun account');
    expect(wrapper.text()).toContain('non fa richieste di rete');
    expect(wrapper.findAll('h2').length).toBeGreaterThanOrEqual(5);
    for (const section of wrapper.findAll('section')) {
      const id = section.attributes('aria-labelledby');
      expect(section.attributes('aria-label') || (id && wrapper.find(`[id="${id}"]`).exists())).toBeTruthy();
    }
  });

  it('does not hard-code the product name in its copy', async () => {
    const { about } = await import('@/i18n/it/about');
    expect(JSON.stringify(about)).not.toContain(APP_NAME);
  });
});
