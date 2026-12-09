import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import TimerDial from '@/components/TimerDial.vue';
import { t } from '@/i18n';

const MIN = 60_000;

function render(props: Record<string, unknown> = {}) {
  return mount(TimerDial, {
    props: { remainingMs: 25 * MIN, progress: 0, phase: 'focus', status: 'idle', ...props },
  });
}

const announced = (w: ReturnType<typeof render>) => w.find('[data-test="timer-announce"]').text();

describe('TimerDial', () => {
  it('shows mm:ss in tabular numerals inside a timer that is not itself a live region', () => {
    const w = render({ remainingMs: 24 * MIN + 59_000 });
    const dial = w.find('[role="timer"]');
    expect(dial.attributes('aria-live')).toBe('off');
    expect(dial.attributes('aria-label')).toBe(t.timer.dial.label(t.common.phase.focus));
    const time = w.find('[data-test="timer-time"]');
    expect(time.text()).toBe('24:59');
    expect(time.classes()).toContain('tnum');
  });

  it('colours itself by phase and names the phase, or says it is paused', async () => {
    const w = render({ phase: 'long_break', status: 'running' });
    expect(w.find('[data-test="timer-dial"]').attributes('data-phase')).toBe('long_break');
    expect(w.find('[data-test="timer-caption"]').text()).toBe(t.common.phase.long_break);
    await w.setProps({ status: 'paused' });
    expect(w.find('[data-test="timer-caption"]').text()).toBe(t.timer.dial.paused);
  });

  it('draws the ring from the progress and hides it at zero', async () => {
    const w = render({ progress: 0 });
    expect(w.find('[data-test="timer-ring"]').exists()).toBe(false);
    await w.setProps({ progress: 0.25 });
    expect(w.find('[data-test="timer-ring"]').attributes('stroke-dasharray')).toBe('0.25 1');
    await w.setProps({ progress: 7 });
    expect(w.find('[data-test="timer-ring"]').attributes('stroke-dasharray')).toBe('1 1');
  });

  it('announces politely only near the end: at five minutes and at one, not every minute', async () => {
    const w = render({ status: 'running' });
    const region = w.find('[data-test="timer-announce"]');
    expect(region.attributes('aria-live')).toBe('polite');
    expect(announced(w)).toBe('');

    // 24:59 … 5:01: the clock moves, whole minutes go by, nothing is said.
    for (const ms of [25 * MIN - 1000, 24 * MIN, 23 * MIN, 10 * MIN, 6 * MIN, 5 * MIN + 1000]) {
      await w.setProps({ remainingMs: ms });
      expect(announced(w), `${ms} ms left`).toBe('');
    }
    // The display reaches 5:00.
    await w.setProps({ remainingMs: 5 * MIN });
    expect(announced(w)).toBe('Mancano 5 minuti');
    // 4, 3 and 2 minutes pass in silence.
    for (const ms of [4 * MIN, 3 * MIN, 2 * MIN, MIN + 1000]) {
      await w.setProps({ remainingMs: ms });
      expect(announced(w)).toBe('Mancano 5 minuti');
    }
    await w.setProps({ remainingMs: MIN });
    expect(announced(w)).toBe('Manca 1 minuto');
    // Nothing for "0 minutes": the phase change speaks instead.
    await w.setProps({ remainingMs: 0 });
    expect(announced(w)).toBe('Manca 1 minuto');
  });
  it('a countdown that jumps past a mark (a sleeping tab) says where it is now', async () => {
    const w = render({ status: 'running' });
    await w.setProps({ remainingMs: 4 * MIN - 20_000 });
    expect(announced(w)).toBe(t.timer.dial.minutesLeft(4));
  });
  it('a short phase that starts below five minutes speaks only at the last one', async () => {
    const w = render({ status: 'running', phase: 'short_break', remainingMs: 3 * MIN });
    await w.setProps({ remainingMs: 2 * MIN });
    expect(announced(w)).toBe('');
    await w.setProps({ remainingMs: MIN });
    expect(announced(w)).toBe('Manca 1 minuto');
  });

  it('announces a phase change with its length, and says nothing for minutes while not running', async () => {
    const w = render({ status: 'running', remainingMs: 1000 });
    await w.setProps({ phase: 'short_break', status: 'idle', remainingMs: 5 * MIN });
    expect(announced(w)).toBe(t.timer.dial.phaseChanged(t.common.phase.short_break, 5));
    expect(announced(w)).toBe('Pausa breve: 5 minuti');

    await w.setProps({ status: 'paused', remainingMs: 4 * MIN });
    expect(announced(w)).toBe('Pausa breve: 5 minuti');
  });

  it('clears the announcement when the timer goes back to idle', async () => {
    const w = render({ status: 'running' });
    await w.setProps({ remainingMs: 5 * MIN });
    expect(announced(w)).not.toBe('');
    await w.setProps({ status: 'idle', remainingMs: 25 * MIN });
    expect(announced(w)).toBe('');
  });

  it('marks clocks of six glyphs so they are set smaller', () => {
    expect(render({ remainingMs: 25 * MIN }).find('[data-test="timer-dial"]').attributes('data-long')).toBeUndefined();
    expect(render({ remainingMs: 180 * MIN }).find('[data-test="timer-dial"]').attributes('data-long')).toBe('');
  });
});
