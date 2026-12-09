import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import TimerControls from '@/components/TimerControls.vue';
import { t } from '@/i18n';

function render(props: Record<string, unknown> = {}) {
  return mount(TimerControls, { props: { status: 'idle', phase: 'focus', ...props } });
}

describe('TimerControls', () => {
  it('the primary button follows the state: Start, Pausa, Riprendi', async () => {
    const w = render();
    const primary = w.find('[data-test="timer-primary"]');
    expect(primary.text()).toBe('Start');
    await primary.trigger('click');
    await w.setProps({ status: 'running' });
    expect(primary.text()).toBe('Pausa');
    await primary.trigger('click');
    await w.setProps({ status: 'paused' });
    expect(primary.text()).toBe('Riprendi');
    await primary.trigger('click');

    expect(w.emitted('start')).toHaveLength(1);
    expect(w.emitted('pause')).toHaveLength(1);
    expect(w.emitted('resume')).toHaveLength(1);
  });

  it('emits reset and skip', async () => {
    const w = render();
    await w.find('[data-test="timer-reset"]').trigger('click');
    await w.find('[data-test="timer-skip"]').trigger('click');
    expect(w.emitted('reset')).toHaveLength(1);
    expect(w.emitted('skip')).toHaveLength(1);
  });

  it('the skip button always reads "Salta"; on a break its name is "Salta la pausa"', async () => {
    const w = render();
    const skip = w.find('[data-test="timer-skip"]');
    expect(skip.text()).toBe('Salta');
    expect(skip.attributes('aria-label')).toBeUndefined();
    await w.setProps({ phase: 'short_break' });
    expect(skip.text()).toBe('Salta');
    expect(skip.attributes('aria-label')).toBe('Salta la pausa');
    expect(skip.attributes('title')).toBe('Salta la pausa');
    await w.setProps({ phase: 'long_break' });
    expect(skip.attributes('aria-label')).toBe(t.timer.controls.skipBreak);
  });

  it('can be asked to take the keyboard on its main button', () => {
    const w = mount(TimerControls, { props: { status: 'idle', phase: 'focus' }, attachTo: document.body });
    (w.vm as unknown as { focusPrimary(): void }).focusPrimary();
    expect(document.activeElement).toBe(w.find('[data-test="timer-primary"]').element);
    w.unmount();
  });

  it('shows the mini-view button only when asked, with an accessible name', async () => {
    const w = render();
    expect(w.find('[data-test="timer-mini"]').exists()).toBe(false);
    await w.setProps({ mini: true });
    const mini = w.find('[data-test="timer-mini"]');
    expect(mini.attributes('aria-label')).toBe(t.timer.controls.mini);
    await mini.trigger('click');
    expect(w.emitted('mini')).toHaveLength(1);
  });

  it('every control is a real button inside a labelled group', () => {
    const w = render({ mini: true });
    expect(w.find('[role="group"]').attributes('aria-label')).toBe(t.timer.controls.group);
    for (const button of w.findAll('button')) {
      expect(button.attributes('type')).toBe('button');
      expect(button.text() || button.attributes('aria-label')).toBeTruthy();
    }
  });
});
