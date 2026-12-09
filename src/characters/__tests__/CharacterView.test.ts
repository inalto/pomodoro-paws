import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import { activeEngineCount } from '../engine';
import { defaultConfig } from '../registry';

const wrappers: VueWrapper[] = [];

function render(props: Record<string, unknown> = {}) {
  const wrapper = mount(CharacterView, { props: { config: defaultConfig('cat'), ...props }, attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}

const rootOf = (wrapper: VueWrapper) => wrapper.element as HTMLElement;
const svgOf = (wrapper: VueWrapper) => rootOf(wrapper).querySelector('svg') as SVGSVGElement;
const shownVariant = (wrapper: VueWrapper, group: string) =>
  Array.from(rootOf(wrapper).querySelectorAll<SVGElement>(`[data-pk-variant-group="${group}"]`))
    .filter((el) => el.style.getPropertyValue('display') !== 'none')
    .map((el) => el.getAttribute('data-pk-variant'));

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.documentElement.removeAttribute('data-motion');
  document.body.replaceChildren();
});

describe('CharacterView', () => {
  it('renders the character inline at the requested size', () => {
    const wrapper = render({ size: 96 });
    expect(svgOf(wrapper)).not.toBeNull();
    expect(svgOf(wrapper).getAttribute('data-pk')).toBe('1');
    expect(rootOf(wrapper).style.width).toBe('96px');
  });

  it('is decorative without a label', () => {
    const wrapper = render();
    expect(wrapper.attributes('aria-hidden')).toBe('true');
    expect(wrapper.attributes('role')).toBeUndefined();
    expect(wrapper.attributes('aria-label')).toBeUndefined();
  });

  it('is an image with an accessible name when a label is given', () => {
    const wrapper = render({ label: 'Il gatto sta lavorando' });
    expect(wrapper.attributes('role')).toBe('img');
    expect(wrapper.attributes('aria-label')).toBe('Il gatto sta lavorando');
    expect(wrapper.attributes('aria-hidden')).toBeUndefined();
    expect(svgOf(wrapper).getAttribute('aria-hidden')).toBe('true');
  });

  it('follows the state prop', async () => {
    const wrapper = render();
    expect(svgOf(wrapper).getAttribute('data-pk-current-state')).toBe('idle');
    await wrapper.setProps({ state: 'focus' });
    expect(svgOf(wrapper).getAttribute('data-pk-current-state')).toBe('focus');
    await wrapper.setProps({ state: 'done' });
    expect(svgOf(wrapper).getAttribute('data-pk-current-state')).toBe('done');
  });

  it('applies colors and variants, also when a reactive config is mutated in place', async () => {
    const config = defaultConfig('cat');
    const wrapper = render({ config });
    expect(svgOf(wrapper).style.getPropertyValue('--pk-fur')).toBe(config.colors.fur);
    expect(shownVariant(wrapper, 'tail')).toEqual(['long']);

    await wrapper.setProps({ config: { ...config, colors: { ...config.colors, fur: '#123456' }, variants: { ...config.variants, tail: 'short' } } });
    expect(svgOf(wrapper).style.getPropertyValue('--pk-fur')).toBe('#123456');
    expect(shownVariant(wrapper, 'tail')).toEqual(['short']);

    // The app passes its reactive prefs object and edits it in place.
    const live = reactive(defaultConfig('cat'));
    await wrapper.setProps({ config: live });
    live.variants.tail = 'fluffy';
    live.colors.fur = '#abcdef';
    await nextTick();
    expect(shownVariant(wrapper, 'tail')).toEqual(['fluffy']);
    expect(svgOf(wrapper).style.getPropertyValue('--pk-fur')).toBe('#abcdef');
  });

  it('accepts a sparse config and an unknown character', async () => {
    const wrapper = render({ config: { id: 'cat', colors: {}, variants: {} } });
    expect(svgOf(wrapper).style.getPropertyValue('--pk-fur')).toBe(defaultConfig('cat').colors.fur);
    await wrapper.setProps({ config: { id: 'dragon', colors: {}, variants: {} } });
    expect(svgOf(wrapper)).not.toBeNull();
  });

  it('reads reduced motion from <html data-motion> and follows its changes', async () => {
    document.documentElement.setAttribute('data-motion', 'reduced');
    const wrapper = render();
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('reduced');

    document.documentElement.setAttribute('data-motion', 'full');
    await nextTick();
    await Promise.resolve();
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('full');

    document.documentElement.setAttribute('data-motion', 'reduced');
    await nextTick();
    await Promise.resolve();
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('reduced');
  });

  it('a still view never moves, whatever <html data-motion> says, and stays out of the pointer loop', async () => {
    document.documentElement.setAttribute('data-motion', 'full');
    const before = activeEngineCount();
    const wrapper = render({ still: true, interactive: false });
    // A thumbnail is drawn when its turn comes (a frame later), not while the page is built.
    expect(wrapper.find('svg').exists()).toBe(false);
    await vi.waitFor(() => expect(wrapper.find('svg').exists()).toBe(true));
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('reduced');
    expect(activeEngineCount()).toBe(before);

    // The page preference changing must not bring a thumbnail to life.
    document.documentElement.setAttribute('data-motion', 'reduced');
    await nextTick();
    document.documentElement.setAttribute('data-motion', 'full');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('reduced');

    await wrapper.setProps({ still: false });
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('full');
    expect(activeEngineCount()).toBe(before + 1);
    document.documentElement.setAttribute('data-motion', 'reduced');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(svgOf(wrapper).getAttribute('data-pk-motion')).toBe('reduced');
  });

  it('releases the engine on unmount', () => {
    const before = activeEngineCount();
    const wrapper = render();
    expect(activeEngineCount()).toBe(before + 1);
    wrapper.unmount();
    wrappers.length = 0;
    expect(activeEngineCount()).toBe(before);
  });
});
