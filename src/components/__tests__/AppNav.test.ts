import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import AppNav from '@/components/AppNav.vue';
import { APP_NAME } from '@/config';
import { t } from '@/i18n';

const Page = { template: '<main />' };
const NAMES = ['timer', 'history', 'stats', 'customize', 'settings', 'about'] as const;

async function render(path = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: NAMES.map((name) => ({ path: name === 'timer' ? '/' : `/${name}`, name, component: Page })),
  });
  await router.push(path);
  await router.isReady();
  const wrapper = mount(AppNav, {
    global: { plugins: [router] },
    slots: { end: '<button type="button" data-test="extra">?</button>' },
  });
  return { wrapper, router };
}

describe('AppNav', () => {
  it('is a labelled navigation landmark with a link to each page', async () => {
    const { wrapper } = await render();
    expect(wrapper.find('nav').attributes('aria-label')).toBe(t.common.nav.label);
    const links = wrapper.findAll('a');
    expect(links.map((a) => a.text())).toEqual(NAMES.map((name) => t.common.nav[name]));
    expect(links.map((a) => a.attributes('href'))).toEqual(['/', '/history', '/stats', '/customize', '/settings', '/about']);
  });

  it('every link has an icon hidden from assistive technology and a visible-or-spoken label', async () => {
    const { wrapper } = await render();
    for (const link of wrapper.findAll('a')) {
      expect(link.find('svg').attributes('aria-hidden')).toBe('true');
      expect(link.find('svg').element.children.length).toBeGreaterThan(0);
      expect(link.find('.text').text()).not.toBe('');
    }
  });

  it('marks the current page with aria-current and follows navigation', async () => {
    const { wrapper, router } = await render('/stats');
    const current = () => wrapper.findAll('a').filter((a) => a.attributes('aria-current') === 'page');
    expect(current().map((a) => a.text())).toEqual([t.common.nav.stats]);

    await router.push('/settings');
    await wrapper.vm.$nextTick();
    expect(current().map((a) => a.text())).toEqual([t.common.nav.settings]);
  });

  it('takes the product name from the config and renders the extra slot', async () => {
    const { wrapper } = await render();
    expect(wrapper.find('.brand').text()).toBe(APP_NAME);
    expect(wrapper.find('[data-test="extra"]').exists()).toBe(true);
  });
});
