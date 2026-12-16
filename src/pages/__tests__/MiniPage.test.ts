import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const mocks = vi.hoisted(() => ({
  start: vi.fn(async () => {}),
  pause: vi.fn(async () => {}),
  resume: vi.fn(async () => {}),
  closeMini: vi.fn(async () => {}),
}));

vi.mock('@/stores/app', async () => {
  const { reactive, computed } = await import('vue');
  const app = reactive({
    timer: { phase: 'focus', status: 'idle', duration_ms: 1_500_000 },
    prefs: { character: { id: 'cat', colors: {}, variants: {} }, background: { id: 'paper', color: null }, theme: 'light' },
    remainingMs: 1_500_000,
  });
  return {
    app,
    progress: computed(() => 1 - app.remainingMs / app.timer.duration_ms),
    start: mocks.start,
    pause: mocks.pause,
    resume: mocks.resume,
  };
});
vi.mock('@/mini', () => ({ closeMini: mocks.closeMini }));
vi.mock('@/components/CharacterView.vue', () => ({
  default: {
    name: 'CharacterView',
    props: ['config', 'state', 'size', 'interactive', 'label'],
    template: '<div data-test="character" :data-state="state" />',
  },
}));

import MiniPage from '@/pages/MiniPage.vue';
import { app } from '@/stores/app';
import { t } from '@/i18n';

type Mutable = { timer: { phase: string; status: string; duration_ms: number }; remainingMs: number };
const state = app as unknown as Mutable;

let wrapper: VueWrapper;
function render() {
  wrapper = mount(MiniPage, { attachTo: document.body });
  return wrapper;
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear());
  state.timer.phase = 'focus';
  state.timer.status = 'idle';
  state.timer.duration_ms = 1_500_000;
  state.remainingMs = 1_500_000;
});
afterEach(() => wrapper?.unmount());

describe('MiniPage', () => {
  it('shows only the character, the time and the phase label at rest', () => {
    const w = render();
    expect(w.find('[data-test="character"]').exists()).toBe(true);
    expect(w.find('[data-test="mini-time"]').text()).toBe('25:00');
    expect(w.find('[data-test="mini-phase"]').text()).toBe(t.common.phase.focus);
    expect(w.find('[data-test="mini-card"]').classes()).not.toContain('is-active');
    // Nothing else carries text.
    expect(w.text().replace(/\s+/g, '')).toBe(`25:00${t.common.phase.focus}`.replace(/\s+/g, ''));
    expect(w.findAll('button')).toHaveLength(2);
  });

  it('reveals the two buttons on hover and on keyboard focus', async () => {
    const w = render();
    const card = w.find('[data-test="mini-card"]');
    await card.trigger('mouseenter');
    expect(card.classes()).toContain('is-active');
    await card.trigger('mouseleave');
    expect(card.classes()).not.toContain('is-active');
    (w.find('[data-test="mini-expand"]').element as HTMLButtonElement).focus();
    await flushPromises();
    expect(card.classes()).toContain('is-active');
    (w.find('[data-test="mini-expand"]').element as HTMLButtonElement).blur();
    await flushPromises();
    expect(card.classes()).not.toContain('is-active');
  });

  it('the card and its non-interactive children are drag regions, the buttons are not', () => {
    const w = render();
    expect(w.find('[data-test="mini-card"]').attributes('data-tauri-drag-region')).toBeDefined();
    expect(w.find('[data-test="mini-time"]').attributes('data-tauri-drag-region')).toBeDefined();
    expect(w.find('[data-test="mini-phase"]').attributes('data-tauri-drag-region')).toBeDefined();
    for (const b of w.findAll('button')) {
      expect(b.attributes('data-tauri-drag-region')).toBeUndefined();
      expect(b.element.closest('[data-tauri-drag-region]')).toBe(w.find('[data-test="mini-card"]').element);
      expect(b.find('[data-tauri-drag-region]').exists()).toBe(false);
    }
  });

  it('play/pause starts when idle', async () => {
    const w = render();
    const btn = w.find('[data-test="mini-toggle"]');
    expect(btn.attributes('aria-label')).toBe(t.mini.start);
    await btn.trigger('click');
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.pause).not.toHaveBeenCalled();
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('play/pause pauses when running', async () => {
    state.timer.status = 'running';
    const w = render();
    const btn = w.find('[data-test="mini-toggle"]');
    expect(btn.attributes('aria-label')).toBe(t.mini.pause);
    await btn.trigger('click');
    expect(mocks.pause).toHaveBeenCalledTimes(1);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('play/pause resumes when paused, and the pause is shown without colour', async () => {
    state.timer.status = 'paused';
    const w = render();
    expect(w.find('[data-test="mini-paused-glyph"]').exists()).toBe(true);
    expect(w.find('[data-test="mini-phase"]').text()).toBe(t.mini.paused);
    const btn = w.find('[data-test="mini-toggle"]');
    expect(btn.attributes('aria-label')).toBe(t.mini.resume);
    await btn.trigger('click');
    expect(mocks.resume).toHaveBeenCalledTimes(1);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('has no pause glyph while running', () => {
    state.timer.status = 'running';
    expect(render().find('[data-test="mini-paused-glyph"]').exists()).toBe(false);
  });

  it('the character follows the timer', async () => {
    const w = render();
    const ch = () => w.find('[data-test="character"]').attributes('data-state');
    expect(ch()).toBe('idle');
    state.timer.status = 'running';
    await flushPromises();
    expect(ch()).toBe('focus');
    state.timer.phase = 'short_break';
    await flushPromises();
    expect(ch()).toBe('break');
    state.timer.status = 'paused';
    await flushPromises();
    expect(ch()).toBe('idle');
  });

  it('the time and the progress follow the store', async () => {
    const w = render();
    state.remainingMs = 750_000;
    await flushPromises();
    expect(w.find('[data-test="mini-time"]').text()).toBe('12:30');
    expect(w.find('[data-test="mini-progress"]').attributes('stroke-dasharray')).toBe('0.5 1');
  });

  it('expand returns to the main window', async () => {
    const w = render();
    const btn = w.find('[data-test="mini-expand"]');
    expect(btn.attributes('aria-label')).toBe(t.mini.expand);
    await btn.trigger('click');
    expect(mocks.closeMini).toHaveBeenCalledTimes(1);
  });

  it('double-click on the card returns to the main window, once', async () => {
    const w = render();
    const card = w.find('[data-test="mini-card"]');
    await card.trigger('mousedown', { button: 0, detail: 2 });
    await card.trigger('dblclick');
    expect(mocks.closeMini).toHaveBeenCalledTimes(1);
  });

  it('a double-click on a button does not return to the main window', async () => {
    const w = render();
    await w.find('[data-test="mini-toggle"]').trigger('dblclick');
    expect(mocks.closeMini).not.toHaveBeenCalled();
  });

  it('Space toggles and Escape returns', async () => {
    state.timer.status = 'running';
    render();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    await flushPromises();
    expect(mocks.pause).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(mocks.closeMini).toHaveBeenCalledTimes(1);
  });

  it('Space on a focused button is left to the button (no double toggle)', async () => {
    const w = render();
    await w.find('[data-test="mini-expand"]').trigger('keydown', { key: ' ', code: 'Space' });
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('marks the document as bare/transparent while mounted', () => {
    const w = render();
    expect(document.documentElement.classList.contains('pk-mini-root')).toBe(true);
    w.unmount();
    expect(document.documentElement.classList.contains('pk-mini-root')).toBe(false);
  });

  it('shows a short message when an action fails', async () => {
    mocks.start.mockRejectedValueOnce(new Error('boom'));
    const w = render();
    await w.find('[data-test="mini-toggle"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="mini-phase"]').text()).toBe(t.mini.errorAction);
  });

  it('paints the panel with the page background chosen in Personalizza', async () => {
    const prefs = (app as unknown as { prefs: { background: { id: string; color: string | null } } }).prefs;
    const w = render();
    const panel = w.find('[data-test="mini-panel"]');
    expect(panel.attributes('aria-hidden')).toBe('true');
    const paper = (panel.element as HTMLElement).style.backgroundColor;
    expect(paper).not.toBe('');
    prefs.background = { id: 'paper', color: '#2f5fb3' };
    await flushPromises();
    expect((panel.element as HTMLElement).style.backgroundColor).not.toBe(paper);
    prefs.background = { id: 'paper', color: null };
  });
});
