import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import ToastHost from '@/components/ToastHost.vue';
import { clearToasts, MAX_TOASTS, toast, toasts, TOAST_MS } from '@/toast';

let wrapper: VueWrapper;

beforeEach(() => {
  vi.useFakeTimers();
  wrapper = mount(ToastHost, { attachTo: document.body });
});

afterEach(() => {
  clearToasts();
  wrapper.unmount();
  vi.useRealTimers();
});

const items = () => wrapper.findAll('[data-test="toast"]');

describe('toast() and ToastHost', () => {
  it('keeps a polite live region in the page even when there is nothing to say', () => {
    const list = wrapper.find('[data-test="toast-list"]');
    expect(list.attributes('aria-live')).toBe('polite');
    expect(items()).toHaveLength(0);
  });

  it('shows a message with its kind and removes it by itself', async () => {
    toast('Salvato', 'success');
    await nextTick();
    expect(items()).toHaveLength(1);
    expect(items()[0].text()).toContain('Salvato');
    expect(items()[0].classes()).toContain('is-success');

    vi.advanceTimersByTime(TOAST_MS.success - 1);
    await nextTick();
    expect(items()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await nextTick();
    expect(items()).toHaveLength(0);
  });

  it('defaults to the info kind and keeps errors longer', async () => {
    toast('Nota');
    toast('Errore', 'error');
    await nextTick();
    expect(items()[0].classes()).toContain('is-info');
    vi.advanceTimersByTime(TOAST_MS.info);
    await nextTick();
    expect(items().map((i) => i.text())).toEqual(['Errore']);
  });

  it('stacks at most three: a fourth pushes the oldest out', async () => {
    for (const n of [1, 2, 3, 4]) toast(`Messaggio ${n}`);
    await nextTick();
    expect(MAX_TOASTS).toBe(3);
    expect(items().map((i) => i.text())).toEqual(['Messaggio 2', 'Messaggio 3', 'Messaggio 4']);
  });

  it('does not repeat the same message twice in a row', async () => {
    toast('Uguale');
    toast('Uguale');
    await nextTick();
    expect(items()).toHaveLength(1);
  });

  it('ignores an empty message', () => {
    toast('   ');
    expect(toasts).toHaveLength(0);
  });

  it('can be dismissed with its labelled button', async () => {
    toast('Da chiudere');
    await nextTick();
    const close = items()[0].find('button');
    expect(close.attributes('aria-label')).toBeTruthy();
    await close.trigger('click');
    expect(items()).toHaveLength(0);
  });

  it('renders the message as text, never as markup', async () => {
    toast('<b>ciao</b>');
    await nextTick();
    expect(items()[0].find('b').exists()).toBe(false);
    expect(items()[0].text()).toContain('<b>ciao</b>');
  });
});
