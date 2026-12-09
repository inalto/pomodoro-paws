import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import SessionDoneBanner from '@/components/SessionDoneBanner.vue';
import { t } from '@/i18n';

describe('SessionDoneBanner', () => {
  it('after a focus session proposes the break, with its length', () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'focus', nextMinutes: 5 } });
    const message = w.find('[data-test="done-message"]');
    expect(message.text()).toBe('Ottimo lavoro! Pausa di 5 minuti?');
    expect(message.attributes('role')).toBe('status');
  });

  it('uses the singular for a one-minute break', () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'focus', nextMinutes: 1 } });
    expect(w.find('[data-test="done-message"]').text()).toBe('Ottimo lavoro! Pausa di 1 minuto?');
  });

  it('after a break proposes another focus session', () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'short_break', nextMinutes: 25 } });
    expect(w.find('[data-test="done-message"]').text()).toBe('Pronto per un altro focus?');
  });

  it('is a message, not a second set of timer buttons: the only control closes it', () => {
    for (const completed of ['focus', 'short_break', 'long_break'] as const) {
      const w = mount(SessionDoneBanner, { props: { completed, nextMinutes: 5 } });
      const buttons = w.findAll('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0].attributes('data-test')).toBe('done-dismiss');
    }
  });

  it('can be dismissed with a labelled button', async () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'long_break', nextMinutes: 25 } });
    const close = w.find('[data-test="done-dismiss"]');
    expect(close.attributes('aria-label')).toBe(t.timer.done.dismiss);
    await close.trigger('click');
    expect(w.emitted('dismiss')).toHaveLength(1);
  });
});
