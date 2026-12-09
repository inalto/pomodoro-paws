import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import PhaseTabs from '@/components/PhaseTabs.vue';
import { t } from '@/i18n';

describe('PhaseTabs', () => {
  it('is a radio group with the three phases, the current one checked', () => {
    const w = mount(PhaseTabs, { props: { phase: 'short_break' } });
    expect(w.find('[role="radiogroup"]').exists()).toBe(true);
    expect(w.find('legend').text()).toBe(t.timer.phases.legend);

    const radios = w.findAll('input[type="radio"]');
    expect(radios).toHaveLength(3);
    expect(new Set(radios.map((r) => r.attributes('name'))).size).toBe(1);
    expect(w.findAll('label').map((l) => l.text())).toEqual([
      t.common.phase.focus, t.common.phase.short_break, t.common.phase.long_break,
    ]);
    expect(radios.map((r) => (r.element as HTMLInputElement).checked)).toEqual([false, true, false]);
    expect(w.find('[data-test="phase-hint"]').exists()).toBe(false);
  });

  it('emits the chosen phase', async () => {
    const w = mount(PhaseTabs, { props: { phase: 'focus' } });
    await w.find('[data-test="phase-long_break"]').setValue(true);
    expect(w.emitted('select')).toEqual([['long_break']]);
  });

  it('is disabled with an explanation while a session is under way', () => {
    const w = mount(PhaseTabs, { props: { phase: 'focus', disabled: true } });
    const group = w.find('fieldset');
    expect(group.attributes('disabled')).toBeDefined();
    const hint = w.find('[data-test="phase-hint"]');
    expect(hint.text()).toBe(t.timer.phases.locked);
    expect(group.attributes('aria-describedby')).toBe(hint.attributes('id'));
    for (const radio of w.findAll('input[type="radio"]')) {
      expect((radio.element as HTMLInputElement).matches(':disabled')).toBe(true);
    }
  });

  it('shows the explanation when the locked tabs are pressed, then hides it again', async () => {
    vi.useFakeTimers();
    try {
      const w = mount(PhaseTabs, { props: { phase: 'focus', disabled: true } });
      const hint = w.find('[data-test="phase-hint"]');
      expect(hint.classes()).not.toContain('is-visible');

      await w.findAll('.face')[1].trigger('click');
      expect(hint.classes()).toContain('is-visible');
      expect(w.emitted('select')).toBeUndefined();

      vi.advanceTimersByTime(4000);
      await w.vm.$nextTick();
      expect(hint.classes()).not.toContain('is-visible');

      // Once the timer is idle again there is nothing to explain.
      await w.findAll('.face')[1].trigger('click');
      await w.setProps({ disabled: false });
      expect(w.find('[data-test="phase-hint"]').exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
