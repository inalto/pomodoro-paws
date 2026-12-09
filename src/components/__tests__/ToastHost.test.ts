import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import ToastHost from '@/components/ToastHost.vue';
import { clearToasts, MAX_TOASTS, pauseToast, resumeToast, toast, toasts, TOAST_MS } from '@/toast';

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

  it('an error stays until it is closed', async () => {
    toast('Non salvato', 'error');
    await nextTick();
    vi.advanceTimersByTime(60 * 60_000);
    await nextTick();
    expect(items().map((i) => i.text())).toEqual(['Non salvato']);
    await items()[0].find('button').trigger('click');
    expect(items()).toHaveLength(0);
  });

  it('errors still make room for newer messages', async () => {
    for (const n of [1, 2, 3, 4]) toast(`Errore ${n}`, 'error');
    await nextTick();
    expect(items().map((i) => i.text())).toEqual(['Errore 2', 'Errore 3', 'Errore 4']);
  });

  it('waits while the pointer is over it, then starts its time again in full', async () => {
    toast('Leggimi');
    await nextTick();
    vi.advanceTimersByTime(TOAST_MS.info - 100);
    await items()[0].trigger('mouseenter');
    vi.advanceTimersByTime(TOAST_MS.info * 3);
    await nextTick();
    expect(items()).toHaveLength(1);

    await items()[0].trigger('mouseleave');
    vi.advanceTimersByTime(TOAST_MS.info - 1);
    await nextTick();
    expect(items()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await nextTick();
    expect(items()).toHaveLength(0);
  });

  it('waits while the keyboard is inside it', async () => {
    toast('Leggimi');
    await nextTick();
    const button = items()[0].find('button').element as HTMLButtonElement;
    button.focus();
    vi.advanceTimersByTime(TOAST_MS.info * 3);
    await nextTick();
    expect(items()).toHaveLength(1);

    button.blur();
    vi.advanceTimersByTime(TOAST_MS.info);
    await nextTick();
    expect(items()).toHaveLength(0);
  });

  it('keeps waiting when the focus leaves but the pointer is still over it', async () => {
    toast('Leggimi');
    await nextTick();
    const button = items()[0].find('button').element as HTMLButtonElement;
    await items()[0].trigger('mouseenter');
    button.focus();
    button.blur();
    vi.advanceTimersByTime(TOAST_MS.info * 2);
    await nextTick();
    expect(items()).toHaveLength(1);
  });

  it('Esc inside a toast closes it and gives the focus to the page', async () => {
    const main = document.createElement('main');
    main.id = 'main';
    main.tabIndex = -1;
    document.body.append(main);
    toast('Da chiudere', 'error');
    await nextTick();
    const button = items()[0].find('button').element as HTMLButtonElement;
    button.focus();
    await items()[0].find('button').trigger('keydown', { key: 'Escape' });
    expect(items()).toHaveLength(0);
    expect(document.activeElement).toBe(main);
    main.remove();
  });

  it('pauseToast and resumeToast leave errors and unknown ids alone', () => {
    toast('Errore', 'error');
    const id = toasts[0].id;
    pauseToast(id);
    resumeToast(id);
    resumeToast(9999);
    vi.advanceTimersByTime(60_000);
    expect(toasts).toHaveLength(1);
  });

  it('renders the message as text, never as markup', async () => {
    toast('<b>ciao</b>');
    await nextTick();
    expect(items()[0].find('b').exists()).toBe(false);
    expect(items()[0].text()).toContain('<b>ciao</b>');
  });
});
