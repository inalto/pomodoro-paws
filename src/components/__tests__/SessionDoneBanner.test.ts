import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import SessionDoneBanner from '@/components/SessionDoneBanner.vue';
import { t } from '@/i18n';

describe('SessionDoneBanner', () => {
  it('after a focus session proposes the break, with its length, and lets you skip it', async () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'focus', nextMinutes: 5 } });
    const message = w.find('[data-test="done-message"]');
    expect(message.text()).toBe('Ottimo lavoro! Pausa di 5 minuti?');
    expect(message.attributes('role')).toBe('status');
    expect(w.find('[data-test="done-start"]').text()).toBe('Inizia la pausa');
    expect(w.find('[data-test="done-skip"]').text()).toBe('Salta la pausa');

    await w.find('[data-test="done-start"]').trigger('click');
    await w.find('[data-test="done-skip"]').trigger('click');
    expect(w.emitted('start')).toHaveLength(1);
    expect(w.emitted('skip')).toHaveLength(1);
  });

  it('uses the singular for a one-minute break', () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'focus', nextMinutes: 1 } });
    expect(w.find('[data-test="done-message"]').text()).toBe('Ottimo lavoro! Pausa di 1 minuto?');
  });

  it('after a break proposes another focus session with a single button', async () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'short_break', nextMinutes: 25 } });
    expect(w.find('[data-test="done-message"]').text()).toBe('Pronto per un altro focus?');
    expect(w.find('[data-test="done-start"]').text()).toBe('Inizia');
    expect(w.find('[data-test="done-skip"]').exists()).toBe(false);
    await w.find('[data-test="done-start"]').trigger('click');
    expect(w.emitted('start')).toHaveLength(1);
  });

  it('can be dismissed with a labelled button', async () => {
    const w = mount(SessionDoneBanner, { props: { completed: 'long_break', nextMinutes: 25 } });
    const close = w.find('[data-test="done-dismiss"]');
    expect(close.attributes('aria-label')).toBe(t.timer.done.dismiss);
    await close.trigger('click');
    expect(w.emitted('dismiss')).toHaveLength(1);
  });
});
