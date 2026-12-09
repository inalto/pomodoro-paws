import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import { t } from '@/i18n';
import { installDialogPolyfill } from './dialogPolyfill';

beforeAll(installDialogPolyfill);

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

function render(props: Record<string, unknown> = {}) {
  wrapper = mount(ConfirmDialog, {
    attachTo: document.body,
    props: { open: false, title: 'Azzerare?', message: 'Il tempo torna all’inizio.', ...props },
  });
  return wrapper;
}

const dialog = (w: VueWrapper) => w.find('dialog').element as HTMLDialogElement;

describe('ConfirmDialog', () => {
  it('is closed until `open` is true, then opens as a modal with title and message', async () => {
    const w = render();
    expect(dialog(w).open).toBe(false);

    await w.setProps({ open: true });
    expect(dialog(w).open).toBe(true);
    expect(w.find('h2').text()).toBe('Azzerare?');
    expect(w.text()).toContain('Il tempo torna all’inizio.');

    await w.setProps({ open: false });
    expect(dialog(w).open).toBe(false);
  });

  it('opens at once when mounted already open', () => {
    expect(dialog(render({ open: true })).open).toBe(true);
  });

  it('is named by its title and described by its message', () => {
    const w = render({ open: true });
    const el = dialog(w);
    expect(document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Azzerare?');
    expect(document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent)
      .toBe('Il tempo torna all’inizio.');
  });

  it('emits confirm and cancel from its buttons, and stays open until the parent closes it', async () => {
    const w = render({ open: true });
    await w.find('[data-test="confirm-ok"]').trigger('click');
    expect(w.emitted('confirm')).toHaveLength(1);
    await w.find('[data-test="confirm-cancel"]').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
    expect(dialog(w).open).toBe(true);
  });

  it('emits cancel on Esc (the platform `cancel` event) without closing by itself', async () => {
    const w = render({ open: true });
    const event = new Event('cancel', { cancelable: true });
    dialog(w).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(w.emitted('cancel')).toHaveLength(1);
    expect(w.emitted('confirm')).toBeUndefined();
  });

  it('emits cancel on a click on the scrim, not on a click inside', async () => {
    const w = render({ open: true });
    await w.find('.dialog-body').trigger('click');
    expect(w.emitted('cancel')).toBeUndefined();
    await w.find('dialog').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });

  it('uses the default labels, or the ones given', async () => {
    const w = render({ open: true });
    expect(w.find('[data-test="confirm-ok"]').text()).toBe(t.common.confirm);
    expect(w.find('[data-test="confirm-cancel"]').text()).toBe(t.common.cancel);
    await w.setProps({ confirmLabel: 'Azzera', cancelLabel: 'Continua' });
    expect(w.find('[data-test="confirm-ok"]').text()).toBe('Azzera');
    expect(w.find('[data-test="confirm-cancel"]').text()).toBe('Continua');
  });

  it('puts the focus on the safe answer: Cancel when dangerous, Confirm otherwise', () => {
    const danger = render({ open: true, danger: true });
    expect(document.activeElement).toBe(danger.find('[data-test="confirm-cancel"]').element);
    expect(danger.find('[data-test="confirm-ok"]').classes()).toContain('btn-danger');
    danger.unmount();

    const plain = render({ open: true });
    expect(document.activeElement).toBe(plain.find('[data-test="confirm-ok"]').element);
    expect(plain.find('[data-test="confirm-ok"]').classes()).toContain('btn-primary');
  });

  it('renders title and message as text, never as markup', () => {
    const w = render({ open: true, title: '<i>x</i>', message: '<img src=x onerror=alert(1)>' });
    expect(w.find('h2').text()).toBe('<i>x</i>');
    expect(w.find('img').exists()).toBe(false);
  });
});
