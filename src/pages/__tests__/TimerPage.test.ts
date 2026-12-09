// The Timer page against the real store and the in-memory fake backend.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const mini = vi.hoisted(() => ({ supported: false, open: vi.fn(async () => {}) }));

vi.mock('@/mini', () => ({ miniSupported: () => mini.supported, openMini: mini.open }));
vi.mock('@/components/CharacterView.vue', () => ({
  default: {
    name: 'CharacterView',
    props: ['config', 'state', 'size', 'interactive', 'label', 'still'],
    template: '<div data-test="character" :data-state="state" :data-size="size" :data-id="config.id" />',
  },
}));

import { setBackendForTests } from '@/backend';
import { createFakeBackend, type FakeBackend, type FakeOverrides } from '@/backend/fake';
import { installDialogPolyfill } from '@/components/__tests__/dialogPolyfill';
import { t } from '@/i18n';
import TimerPage from '@/pages/TimerPage.vue';
import { __resetForTests, app, initApp, localDate } from '@/stores/app';
import { clearToasts, toasts } from '@/toast';

const MIN = 60_000;
const QUIET = { prefs: { askDailyGoal: false } } satisfies FakeOverrides;

let backend: FakeBackend;
let wrapper: VueWrapper | undefined;

beforeAll(installDialogPolyfill);

beforeEach(() => {
  // Date and timers are faked so a whole session can pass in a test; setImmediate stays real
  // for flushPromises().
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.localStorage.clear();
  mini.supported = false;
  mini.open.mockClear();
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  clearToasts();
  __resetForTests();
  setBackendForTests(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(overrides: FakeOverrides = QUIET): Promise<VueWrapper> {
  backend = createFakeBackend(overrides);
  setBackendForTests(backend);
  await initApp();
  return remount();
}

async function remount(): Promise<VueWrapper> {
  wrapper?.unmount();
  wrapper = mount(TimerPage, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

/** Let time pass: the store's ticker notices the end of the phase and the core completes it. */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flushPromises();
}

async function click(selector: string): Promise<void> {
  await wrapper!.find(selector).trigger('click');
  await flushPromises();
}

const text = (selector: string) => wrapper!.find(selector).text();
const exists = (selector: string) => wrapper!.find(selector).exists();
const isOpen = (selector: string) => (wrapper!.find(selector).element as HTMLDialogElement).open;
const resetDialog = () => wrapper!.findAll('dialog').find((d) => d.classes().includes('confirm'))!;
const runningFocus = (): FakeOverrides => ({
  ...QUIET,
  timer: {
    status: 'running', ends_at_ms: Date.now() + 20 * MIN, remaining_ms: 20 * MIN,
    session_id: 'session-1', started_at_ms: Date.now() - 5 * MIN,
  },
});

describe('TimerPage: at rest', () => {
  it('greets with the empty state, exactly as written, when idle and nothing is done today', async () => {
    await open();
    expect(text('[data-test="timer-hint"]')).toBe('Il gatto è pronto. Premi Start quando lo sei anche tu.');
    expect(text('[data-test="timer-time"]')).toBe('25:00');
    expect(text('[data-test="timer-primary"]')).toBe('Start');
    expect(wrapper!.find('main').exists()).toBe(true);
    expect(wrapper!.find('h1').text()).toBe(t.timer.title);
  });

  it.each([
    ['tomato', 'Il pomodoro è pronto. Premi Start quando lo sei anche tu.'],
    ['fox', 'La volpe è pronta. Premi Start quando lo sei anche tu.'],
    ['bear', 'L’orso è pronto. Premi Start quando lo sei anche tu.'],
  ])('names the companion on screen in the greeting, with its article and gender: %s', async (id, sentence) => {
    await open({ prefs: { askDailyGoal: false, character: { id, colors: {}, variants: {} } } });
    expect(text('[data-test="timer-hint"]')).toBe(sentence);
    expect(text('[data-test="timer-hint"]')).not.toMatch(/gatto/i);
  });

  it('keeps the cat greeting for a stored character that no longer exists (the cat is shown)', async () => {
    await open({ prefs: { askDailyGoal: false, character: { id: 'unicorn', colors: {}, variants: {} } } });
    expect(text('[data-test="timer-hint"]')).toBe(t.timer.emptyState);
  });

  it('does not say "Premi Start" to begin working when the idle phase is a break', async () => {
    await open({ ...QUIET, timer: { phase: 'short_break' } });
    expect(text('[data-test="timer-hint"]')).toBe('');
  });

  it('the hint stays in the page as a live region, and takes room only while it says something', async () => {
    await open({ ...QUIET, today: { pomodoros: 2 } });
    const hint = wrapper!.find('[data-test="timer-hint"]');
    expect(hint.attributes('role')).toBe('status');
    expect(hint.classes()).toContain('is-empty');
    await click('[data-test="timer-primary"]');
    await click('[data-test="timer-primary"]');
    expect(hint.text()).toBe(t.timer.pausedHint);
    expect(hint.classes()).not.toContain('is-empty');
  });

  it('drops the empty state once something was completed today', async () => {
    await open({ ...QUIET, today: { pomodoros: 2 } });
    expect(text('[data-test="timer-hint"]')).toBe('');
  });

  it('shows the character idle, in the configured look', async () => {
    await open({ prefs: { askDailyGoal: false, character: { id: 'fox', colors: {}, variants: {} } } });
    const character = wrapper!.find('[data-test="character"]');
    expect(character.attributes('data-state')).toBe('idle');
    expect(character.attributes('data-id')).toBe('fox');
    expect(Number(character.attributes('data-size'))).toBeGreaterThanOrEqual(136);
    expect(Number(character.attributes('data-size'))).toBeLessThanOrEqual(200);
  });

  it('shows the cycle and the goal of today', async () => {
    await open({ ...QUIET, timer: { cycle_index: 2 }, today: { pomodoros: 3, goal: 8 } });
    expect(wrapper!.find('[data-test="cycle-dots"]').attributes('aria-label')).toBe(t.timer.cycle.label(2, 4));
    expect(text('[data-test="goal-text"]')).toBe('3 di 8 pomodori oggi');
  });
});

describe('TimerPage: start, pause, resume', () => {
  it('Start runs the timer, Pausa pauses it, Riprendi resumes it', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('running');
    expect(text('[data-test="timer-primary"]')).toBe('Pausa');
    expect(text('[data-test="timer-hint"]')).toBe('');
    expect(wrapper!.find('[data-test="character"]').attributes('data-state')).toBe('focus');

    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('paused');
    expect(text('[data-test="timer-primary"]')).toBe('Riprendi');
    expect(text('[data-test="timer-hint"]')).toBe(t.timer.pausedHint);
    expect(wrapper!.find('[data-test="character"]').attributes('data-state')).toBe('idle');

    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('running');
    expect(backend.commands()).toEqual(['start', 'pause', 'resume']);
  });

  it('counts down from the end timestamp', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(61_000);
    expect(text('[data-test="timer-time"]')).toBe('23:59');
    expect(text('[data-test="timer-announce"]')).toBe('');
    await advance(19 * MIN);
    expect(text('[data-test="timer-announce"]')).toBe(t.timer.dial.minutesLeft(5));
  });

  it('the character relaxes while a break runs', async () => {
    await open({ ...QUIET, timer: { phase: 'short_break' } });
    await click('[data-test="timer-primary"]');
    expect(wrapper!.find('[data-test="character"]').attributes('data-state')).toBe('break');
  });

  it('tells the user when a command fails, and keeps working', async () => {
    await open();
    backend.respondWith('timer', { type: 'error', message: 'boom' });
    await click('[data-test="timer-primary"]');
    expect(toasts.map((x) => [x.message, x.kind])).toEqual([[t.timer.shell.actionFailed, 'error']]);
    expect(app.timer.status).toBe('idle');

    backend.clearResponse('timer');
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('running');
  });
});

describe('TimerPage: reset', () => {
  it('while running asks first, and resets only on confirm', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(90_000);
    expect(resetDialog().element.hasAttribute('open')).toBe(false);

    await click('[data-test="timer-reset"]');
    expect(resetDialog().element.hasAttribute('open')).toBe(true);
    expect(resetDialog().text()).toContain(t.timer.reset.title);
    expect(backend.commands()).not.toContain('reset');
    expect(app.timer.status).toBe('running');

    // "Continua la sessione": nothing happens.
    await click('[data-test="confirm-cancel"]');
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands()).not.toContain('reset');
    expect(app.timer.status).toBe('running');

    // Esc: the same.
    await click('[data-test="timer-reset"]');
    resetDialog().element.dispatchEvent(new Event('cancel', { cancelable: true }));
    await flushPromises();
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands()).not.toContain('reset');

    // "Azzera".
    await click('[data-test="timer-reset"]');
    await click('[data-test="confirm-ok"]');
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands().filter((c) => c === 'reset')).toHaveLength(1);
    expect(app.timer.status).toBe('idle');
    expect(text('[data-test="timer-time"]')).toBe('25:00');
  });

  it('while paused asks too', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('paused');
    await click('[data-test="timer-reset"]');
    expect(resetDialog().element.hasAttribute('open')).toBe(true);
    expect(backend.commands()).not.toContain('reset');
  });

  it('when idle resets at once, without asking', async () => {
    await open();
    await click('[data-test="timer-reset"]');
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands()).toEqual(['reset']);
  });
});

describe('TimerPage: phases', () => {
  it('lets the phase be chosen while idle', async () => {
    await open();
    expect(wrapper!.find('[data-test="phase-tabs"]').attributes('disabled')).toBeUndefined();
    await wrapper!.find('[data-test="phase-long_break"]').setValue(true);
    await flushPromises();
    expect(backend.requestsOf('timer').at(-1)?.command).toEqual({ type: 'select_phase', phase: 'long_break' });
    expect(app.timer.phase).toBe('long_break');
    expect(text('[data-test="timer-time"]')).toBe('15:00');
  });

  it('disables the phase tabs, with an explanation, while a session runs or is paused', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    expect(wrapper!.find('[data-test="phase-tabs"]').attributes('disabled')).toBeDefined();
    expect(text('[data-test="phase-hint"]')).toBe(t.timer.phases.locked);
    for (const radio of wrapper!.findAll('[data-test="phase-tabs"] input')) {
      expect((radio.element as HTMLInputElement).matches(':disabled')).toBe(true);
    }

    await click('[data-test="timer-primary"]'); // paused
    expect(wrapper!.find('[data-test="phase-tabs"]').attributes('disabled')).toBeDefined();

    await click('[data-test="timer-reset"]');
    await click('[data-test="confirm-ok"]');
    expect(wrapper!.find('[data-test="phase-tabs"]').attributes('disabled')).toBeUndefined();
    expect(exists('[data-test="phase-hint"]')).toBe(false);
  });

  it('the skip button reads "Salta", is named "Salta la pausa" on a break, and skips an idle phase at once', async () => {
    await open();
    expect(text('[data-test="timer-skip"]')).toBe('Salta');
    await click('[data-test="timer-skip"]');
    expect(app.timer.phase).toBe('short_break');
    expect(text('[data-test="timer-skip"]')).toBe('Salta');
    expect(wrapper!.find('[data-test="timer-skip"]').attributes('aria-label')).toBe('Salta la pausa');
    await click('[data-test="timer-skip"]');
    expect(app.timer.phase).toBe('focus');
    expect(backend.commands()).toEqual(['skip', 'skip']);
    expect(isOpen(SKIP_DIALOG)).toBe(false);
  });
});

const SKIP_DIALOG = 'dialog[data-test="skip-confirm"]';

describe('TimerPage: skipping a focus that is under way', () => {
  it('asks first, says what is lost, and keeps the session when the answer is "Continua"', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(10 * MIN);
    backend.clearRequests();

    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(true);
    expect(text(`${SKIP_DIALOG} h2`)).toBe('Saltare questo focus?');
    expect(text(SKIP_DIALOG)).toContain('Il pomodoro in corso non verrà contato.');
    expect(text(`${SKIP_DIALOG} [data-test="confirm-ok"]`)).toBe('Salta');
    expect(text(`${SKIP_DIALOG} [data-test="confirm-cancel"]`)).toBe('Continua');
    expect(backend.commands()).toEqual([]);

    await click(`${SKIP_DIALOG} [data-test="confirm-cancel"]`);
    expect(isOpen(SKIP_DIALOG)).toBe(false);
    expect(backend.commands()).toEqual([]);
    expect(app.timer.status).toBe('running');
    expect(app.timer.phase).toBe('focus');
    expect(text('[data-test="timer-time"]')).toBe('15:00');
  });

  it('skips on "Salta"', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(10 * MIN);
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    await click(`${SKIP_DIALOG} [data-test="confirm-ok"]`);
    expect(isOpen(SKIP_DIALOG)).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('short_break');
  });

  it('asks while paused too', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(10 * MIN);
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('paused');
    await advance(30 * MIN); // time spent in pause is not work, but the ten minutes before it are
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(true);
    expect(backend.commands()).toEqual([]);
  });

  it('a focus that has only just started is skipped at once, running or paused', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(59_000);
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('short_break');

    await click('[data-test="timer-skip"]'); // the idle break: back to focus
    await click('[data-test="timer-primary"]');
    await advance(20_000);
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('paused');
    await advance(30 * MIN);
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
  });

  it('asks from the first minute on', async () => {
    await open();
    await click('[data-test="timer-primary"]');
    await advance(MIN);
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(true);
    expect(backend.commands()).toEqual([]);
  });

  it('a running break is skipped at once, however long it has been going: nothing is lost', async () => {
    await open({ ...QUIET, timer: { phase: 'short_break' } });
    await click('[data-test="timer-primary"]');
    await advance(3 * MIN);
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(isOpen(SKIP_DIALOG)).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('focus');
  });
});

describe('TimerPage: when a phase completes', () => {
  async function finishFocus(overrides: FakeOverrides = QUIET): Promise<void> {
    await open({ ...overrides, settings: { focus_min: 1, short_break_min: 5, ...overrides.settings } });
    await click('[data-test="timer-primary"]');
    await advance(61_000);
  }

  it('after a focus session proposes the break; Start starts it', async () => {
    await finishFocus();
    expect(app.timer.phase).toBe('short_break');
    expect(app.timer.status).toBe('idle');
    expect(text('[data-test="done-message"]')).toBe('Ottimo lavoro! Pausa di 5 minuti?');
    expect(text('[data-test="timer-hint"]')).toBe('');
    expect(text('[data-test="timer-primary"]')).toBe('Start');

    backend.clearRequests();
    await click('[data-test="timer-primary"]');
    expect(backend.commands()).toEqual(['start']);
    expect(app.timer.status).toBe('running');
    expect(app.timer.phase).toBe('short_break');
    expect(exists('[data-test="done-banner"]')).toBe(false);
  });

  it('the proposal is one message: the only buttons that act on the timer are the usual ones', async () => {
    await finishFocus();
    const banner = wrapper!.find('[data-test="done-banner"]');
    expect(banner.findAll('button').map((b) => b.attributes('data-test'))).toEqual(['done-dismiss']);
    expect(wrapper!.findAll('[data-test="timer-primary"]')).toHaveLength(1);
    expect(wrapper!.findAll('[data-test="timer-skip"]')).toHaveLength(1);
    // During the break the task is for the focus that comes next.
    expect(wrapper!.find('.task label').text()).toContain('Cosa farai nel prossimo focus?');
  });

  it('"Salta" goes straight back to focus, without asking: a break that has not started loses nothing', async () => {
    await finishFocus();
    backend.clearRequests();
    await click('[data-test="timer-skip"]');
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('focus');
    expect(app.timer.status).toBe('idle');
    expect(exists('[data-test="done-banner"]')).toBe(false);
    expect(isOpen(SKIP_DIALOG)).toBe(false);
  });

  it('after a break asks "Pronto per un altro focus?"; Start starts it', async () => {
    await open({ ...QUIET, timer: { phase: 'short_break' }, settings: { short_break_min: 1 } });
    await click('[data-test="timer-primary"]');
    await advance(61_000);
    expect(text('[data-test="done-message"]')).toBe('Pronto per un altro focus?');

    backend.clearRequests();
    await click('[data-test="timer-primary"]');
    expect(backend.commands()).toEqual(['start']);
    expect(app.timer.phase).toBe('focus');
    expect(app.timer.status).toBe('running');
  });

  it('closing the message with the keyboard on it moves the keyboard to Start, not to nowhere', async () => {
    await finishFocus();
    const close = wrapper!.find('[data-test="done-dismiss"]');
    (close.element as HTMLElement).focus();
    await close.trigger('click');
    await flushPromises();
    expect(exists('[data-test="done-banner"]')).toBe(false);
    expect(document.activeElement).toBe(wrapper!.find('[data-test="timer-primary"]').element);
  });

  it('the character celebrates for a few seconds, then settles', async () => {
    await finishFocus();
    const state = () => wrapper!.find('[data-test="character"]').attributes('data-state');
    expect(state()).toBe('done');
    await advance(6000);
    expect(state()).toBe('idle');
  });

  it('the celebration ends as soon as the proposed phase is started: the character goes on a break', async () => {
    await finishFocus();
    const state = () => wrapper!.find('[data-test="character"]').attributes('data-state');
    expect(state()).toBe('done');
    await click('[data-test="timer-primary"]');
    expect(app.timer.status).toBe('running');
    expect(state()).toBe('break');
    // The timer of the celebration does not come back to change anything later.
    await advance(6000);
    expect(state()).toBe('break');
  });

  it('a phase that started on its own is still celebrated for a few seconds', async () => {
    await finishFocus({ ...QUIET, settings: { auto_start_breaks: true } });
    const state = () => wrapper!.find('[data-test="character"]').attributes('data-state');
    expect(app.timer.status).toBe('running');
    expect(state()).toBe('done');
    await advance(6000);
    expect(state()).toBe('break');
  });

  it('shows no banner when the next phase started on its own', async () => {
    await finishFocus({ ...QUIET, settings: { auto_start_breaks: true } });
    expect(app.timer.phase).toBe('short_break');
    expect(app.timer.status).toBe('running');
    expect(exists('[data-test="done-banner"]')).toBe(false);
  });

  it('the banner goes away when dismissed, or when the timer moves on by other means', async () => {
    await finishFocus();
    await click('[data-test="done-dismiss"]');
    expect(exists('[data-test="done-banner"]')).toBe(false);
    expect(app.timer.phase).toBe('short_break');

    // Complete the break, then start the focus with the main button instead of the banner.
    await click('[data-test="timer-primary"]');
    await advance(5 * MIN + 1000);
    expect(exists('[data-test="done-banner"]')).toBe(true);
    await click('[data-test="timer-primary"]');
    expect(exists('[data-test="done-banner"]')).toBe(false);
  });

  it('counts the pomodoro towards the goal', async () => {
    await finishFocus({ ...QUIET, today: { goal: 1 } });
    expect(text('[data-test="goal-text"]')).toContain(t.timer.goal.reached);
    expect(text('[data-test="goal-text"]')).toContain('1 di 1 pomodori oggi');
  });
});

describe('TimerPage: task and keyboard', () => {
  it('Enter in the task field moves the keyboard to Start', async () => {
    await open();
    const input = wrapper!.find('[data-test="task-input"]');
    (input.element as HTMLInputElement).focus();
    await input.setValue('Capitolo 3');
    await input.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(app.timer.task).toBe('Capitolo 3');
    expect(document.activeElement).toBe(wrapper!.find('[data-test="timer-primary"]').element);
  });

  it('on a touch screen Enter just closes the on-screen keyboard', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', media: query }));
    await open();
    const input = wrapper!.find('[data-test="task-input"]');
    (input.element as HTMLInputElement).focus();
    await input.setValue('Capitolo 3');
    await input.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(document.activeElement).not.toBe(input.element);
    expect(document.activeElement).not.toBe(wrapper!.find('[data-test="timer-primary"]').element);
    vi.unstubAllGlobals();
  });
});

describe('TimerPage: task', () => {
  it('saves what is typed through the core when the field is left', async () => {
    await open();
    const input = wrapper!.find('[data-test="task-input"]');
    await input.setValue('  Scrivere il report  ');
    await input.trigger('blur');
    await flushPromises();
    expect(backend.requestsOf('timer').map((r) => r.command)).toEqual([{ type: 'set_task', task: 'Scrivere il report' }]);
    expect(app.timer.task).toBe('Scrivere il report');
  });

  it('while a focus session runs shows the task as text under the timer, with an edit button', async () => {
    await open();
    await wrapper!.find('[data-test="task-input"]').setValue('Ripassare');
    await flushPromises();
    await click('[data-test="timer-primary"]');
    expect(exists('[data-test="task-input"]')).toBe(false);
    expect(text('[data-test="task-text"]')).toBe('Ripassare');
    expect(wrapper!.find('[data-test="task-edit"]').attributes('aria-label')).toBe(t.timer.task.edit);
  });

  it('renders a task with HTML in it literally', async () => {
    await open({ ...runningFocus(), timer: { ...runningFocus().timer, task: '<b>urgente</b><script>alert(1)</script>' } });
    const shown = wrapper!.find('[data-test="task-text"]');
    expect(shown.text()).toBe('<b>urgente</b><script>alert(1)</script>');
    expect(shown.element.children).toHaveLength(0);
    expect(wrapper!.find('[data-test="task-view"] b').exists()).toBe(false);
    expect(wrapper!.find('script').exists()).toBe(false);
  });

  it('keeps the field during a break, where the task is for the next focus', async () => {
    await open({ ...QUIET, timer: { phase: 'short_break' } });
    await click('[data-test="timer-primary"]');
    expect(exists('[data-test="task-input"]')).toBe(true);
  });

  it('suggests the recent tasks from the core, and refreshes them when data changes', async () => {
    backend = createFakeBackend(QUIET);
    backend.respondWith('recent_tasks', { type: 'tasks', tasks: ['Email', 'Capitolo 3'] });
    setBackendForTests(backend);
    await initApp();
    await remount();
    const values = () => wrapper!.findAll('datalist option').map((o) => o.attributes('value'));
    expect(backend.requestsOf('recent_tasks')[0]).toEqual({ type: 'recent_tasks', limit: 8 });
    expect(values()).toEqual(['Email', 'Capitolo 3']);

    backend.respondWith('recent_tasks', { type: 'tasks', tasks: ['Nuovo', 'Email'] });
    backend.emit({ type: 'data_changed' });
    await flushPromises();
    expect(values()).toEqual(['Nuovo', 'Email']);
  });
});

describe('TimerPage: daily goal', () => {
  const ASKING = { prefs: { askDailyGoal: true, defaultGoal: 6 } } satisfies FakeOverrides;
  const key = () => `pk.goalPrompt.${localDate()}`;

  it('asks once on the first visit of the day, proposing the default goal', async () => {
    await open(ASKING);
    expect(isOpen('[data-test="goal-prompt"]')).toBe(true);
    expect(wrapper!.find('[data-test="goal-prompt"] h2').text()).toBe('Quanti pomodori vuoi chiudere oggi?');
    expect((wrapper!.find('[data-test="goal-input"]').element as HTMLInputElement).value).toBe('6');
  });

  it('"Imposta" stores the goal for today and as the proposal for tomorrow, and does not ask again', async () => {
    await open(ASKING);
    await click('[data-test="goal-increase"]');
    await wrapper!.find('[data-test="goal-prompt"] form').trigger('submit');
    await flushPromises();

    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    expect(backend.requestsOf('set_goal')).toEqual([{ type: 'set_goal', date: localDate(), target: 7 }]);
    expect(app.today.goal).toBe(7);
    expect(app.prefs.defaultGoal).toBe(7);
    expect(app.prefs.askDailyGoal).toBe(true);
    expect(text('[data-test="goal-text"]')).toBe('0 di 7 pomodori oggi');

    await remount();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
  });

  it('"Non oggi" is remembered for the date: no second question the same day', async () => {
    await open(ASKING);
    await click('[data-test="goal-dismiss"]');
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    expect(window.localStorage.getItem(key())).not.toBeNull();
    expect(backend.requestsOf('set_goal')).toEqual([]);
    expect(backend.requestsOf('set_prefs')).toEqual([]);

    // Coming back to the page later the same day …
    await remount();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    // … and after a restart of the app.
    wrapper!.unmount();
    wrapper = undefined;
    __resetForTests();
    await open(ASKING);
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
  });

  it('asks again the next day, and forgets the old mark', async () => {
    await open(ASKING);
    await click('[data-test="goal-dismiss"]');
    const yesterday = key();
    wrapper!.unmount();
    wrapper = undefined;
    __resetForTests();

    vi.setSystemTime(new Date(2026, 11, 10, 9, 0, 0));
    await open(ASKING);
    expect(isOpen('[data-test="goal-prompt"]')).toBe(true);
    await click('[data-test="goal-dismiss"]');
    expect(window.localStorage.getItem(yesterday)).toBeNull();
    expect(window.localStorage.getItem(key())).not.toBeNull();
  });

  it('is not asked again in the same visit where the browser gives the page no storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    await open(ASKING);
    expect(isOpen('[data-test="goal-prompt"]')).toBe(true);
    await click('[data-test="goal-dismiss"]');
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);

    // The user visits Storico and comes back: the page is created anew.
    await remount();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    await remount();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
  });

  it('closing the question it opened by itself leaves the keyboard on Start', async () => {
    await open(ASKING);
    await click('[data-test="goal-dismiss"]');
    await flushPromises();
    expect(document.activeElement).toBe(wrapper!.find('[data-test="timer-primary"]').element);
  });

  it('Esc counts as "Non oggi"', async () => {
    await open(ASKING);
    wrapper!.find('[data-test="goal-prompt"]').element.dispatchEvent(new Event('cancel', { cancelable: true }));
    await flushPromises();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    expect(window.localStorage.getItem(key())).not.toBeNull();
  });

  it('"Non chiedermelo più" turns the question off in the preferences', async () => {
    await open(ASKING);
    await wrapper!.find('[data-test="goal-dont-ask"]').setValue(true);
    await click('[data-test="goal-dismiss"]');
    expect(app.prefs.askDailyGoal).toBe(false);
    expect((backend.requestsOf('set_prefs').at(-1)?.prefs as { askDailyGoal: boolean }).askDailyGoal).toBe(false);
  });

  it('does not ask when the preference is off, when a goal is already set, or over a running session', async () => {
    await open(QUIET);
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    wrapper!.unmount();
    wrapper = undefined;
    __resetForTests();

    await open({ ...ASKING, today: { goal: 4 } });
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    wrapper!.unmount();
    wrapper = undefined;
    __resetForTests();

    await open({ ...runningFocus(), ...ASKING });
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
  });

  it('the goal strip opens the editor: change the goal, or remove it without being asked again', async () => {
    await open({ ...ASKING, today: { goal: 4, pomodoros: 1 } });
    await click('[data-test="goal-progress"]');
    expect(isOpen('[data-test="goal-prompt"]')).toBe(true);
    expect(wrapper!.find('[data-test="goal-prompt"] h2').text()).toBe(t.timer.goal.editTitle);
    expect((wrapper!.find('[data-test="goal-input"]').element as HTMLInputElement).value).toBe('4');
    expect(exists('[data-test="goal-dont-ask"]')).toBe(false);

    await click('[data-test="goal-decrease"]');
    await wrapper!.find('[data-test="goal-prompt"] form').trigger('submit');
    await flushPromises();
    expect(app.today.goal).toBe(3);
    expect(text('[data-test="goal-text"]')).toBe('1 di 3 pomodori oggi');

    await click('[data-test="goal-progress"]');
    await click('[data-test="goal-remove"]');
    expect(backend.requestsOf('set_goal').at(-1)).toEqual({ type: 'set_goal', date: localDate(), target: null });
    expect(app.today.goal).toBeNull();
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
  });

  it('cancelling the editor changes nothing', async () => {
    await open({ ...QUIET, today: { goal: 4 } });
    await click('[data-test="goal-progress"]');
    await click('[data-test="goal-increase"]');
    await click('[data-test="goal-dismiss"]');
    expect(isOpen('[data-test="goal-prompt"]')).toBe(false);
    expect(backend.requestsOf('set_goal')).toEqual([]);
    expect(window.localStorage.getItem(key())).toBeNull();
  });
});

describe('TimerPage: mini view', () => {
  it('has no mini button where a mini view cannot exist', async () => {
    await open();
    expect(exists('[data-test="timer-mini"]')).toBe(false);
  });

  it('opens the mini view where it is supported, and reports a failure', async () => {
    mini.supported = true;
    await open();
    await click('[data-test="timer-mini"]');
    expect(mini.open).toHaveBeenCalledTimes(1);

    mini.open.mockRejectedValueOnce(new Error('blocked'));
    await click('[data-test="timer-mini"]');
    expect(toasts.at(-1)?.message).toBe(t.timer.shell.miniFailed);
  });
});
