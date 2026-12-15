import { flushPromises, mount } from '@vue/test-utils';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import type { ImportReport } from '@/types';

const mocks = vi.hoisted(() => ({
  audio: { unlock: vi.fn(async () => {}), play: vi.fn(), previewAmbient: vi.fn() },
  toast: vi.fn(),
  transfer: {
    exportHistory: vi.fn(async (_includeSettings: boolean) => true),
    pickImportFile: vi.fn(async (): Promise<string | null> => null),
    previewImport: vi.fn(),
    runImport: vi.fn(),
    fileHasSettings: vi.fn((_text: string) => false),
  },
  requestPermission: vi.fn(async (): Promise<string> => 'granted'),
  miniSupport: vi.fn(() => ({ alwaysOnTop: true, allDesktops: true, dock: true })),
}));
vi.mock('@/mini', () => ({ miniWindowSupport: mocks.miniSupport }));

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  const state = reactive({
    timer: { status: 'idle' as string },
    settings: {
      focus_min: 25, short_break_min: 5, long_break_min: 15, cycles_before_long: 4,
      auto_start_breaks: false, auto_start_focus: false, notifications: false,
    },
    prefs: defaultPrefs(),
  });
  return {
    app: state,
    saveSettings: vi.fn(async (patch: object) => { Object.assign(state.settings, patch); }),
    savePrefs: vi.fn(async (patch: object) => { Object.assign(state.prefs, patch); }),
    call: vi.fn(async () => ({ type: 'ok' })),
    refresh: vi.fn(async () => {}),
  };
});
vi.mock('@/audio', () => ({ audio: mocks.audio }));
vi.mock('@/toast', () => ({ toast: mocks.toast }));
vi.mock('@/transfer', () => mocks.transfer);
vi.mock('@/composables/useNotifications', () => ({
  useNotifications: () => ({ permission: permissionRef, requestPermission: mocks.requestPermission }),
}));
vi.mock('@/components/ConfirmDialog.vue', () => ({
  default: defineComponent({
    name: 'ConfirmDialog',
    props: { open: Boolean, title: String, message: String, confirmLabel: String, cancelLabel: String, danger: Boolean },
    emits: ['confirm', 'cancel'],
    setup(props, { emit }) {
      return () =>
        props.open
          ? h('div', { role: 'alertdialog', 'data-testid': 'confirm' }, [
              h('p', { 'data-testid': 'confirm-message' }, `${props.title} ${props.message}`),
              h('button', { 'data-testid': 'confirm-yes', onClick: () => emit('confirm') }, props.confirmLabel),
              h('button', { 'data-testid': 'confirm-no', onClick: () => emit('cancel') }, props.cancelLabel),
            ])
          : null;
    },
  }),
}));

const permissionRef = ref('default');

import { __resetCommitForTests } from '@/commit';
import { installDialogPolyfill } from '@/components/__tests__/dialogPolyfill';
import { LOFI_TRACK_IDS } from '@/audio/lofi-tracks';
import { t } from '@/i18n';
import { defaultPrefs } from '@/prefs';
import SettingsPage from '@/pages/SettingsPage.vue';
import { app, call, refresh, savePrefs, saveSettings } from '@/stores/app';

const state = app as unknown as {
  timer: { status: string };
  settings: Record<string, number | boolean>;
  prefs: ReturnType<typeof defaultPrefs>;
};

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  dry_run: true, sessions_total: 132, sessions_added: 40, sessions_updated: 3, sessions_unchanged: 85,
  sessions_duplicate: 4, sessions_deleted: 0, goals_added: 12, goals_updated: 0, goals_unchanged: 0,
  settings_applied: false, errors: [], ...over,
});

const tid = (id: string) => `[data-testid="${id}"]`;

beforeAll(installDialogPolyfill);

beforeEach(() => {
  vi.clearAllMocks();
  __resetCommitForTests();
  permissionRef.value = 'default';
  mocks.requestPermission.mockImplementation(async () => 'granted');
  mocks.transfer.pickImportFile.mockResolvedValue(null);
  mocks.transfer.fileHasSettings.mockReturnValue(false);
  mocks.miniSupport.mockReturnValue({ alwaysOnTop: true, allDesktops: true, dock: true });
  state.timer.status = 'idle';
  Object.assign(state.settings, {
    focus_min: 25, short_break_min: 5, long_break_min: 15, cycles_before_long: 4,
    auto_start_breaks: false, auto_start_focus: false, notifications: false,
  });
  Object.assign(state.prefs, defaultPrefs());
});

describe('SettingsPage — timer', () => {
  it('has no Save button: changing a duration calls saveSettings at once', async () => {
    const wrapper = mount(SettingsPage);
    expect(wrapper.text()).not.toMatch(/\bSalva\b/);

    await wrapper.find(`${tid('stepper-focus_min')} button:last-of-type`).trigger('click');
    expect(saveSettings).toHaveBeenCalledWith({ focus_min: 26 });

    const input = wrapper.find<HTMLInputElement>(`${tid('stepper-short_break_min')} input`);
    await input.setValue('7');
    expect(saveSettings).toHaveBeenLastCalledWith({ short_break_min: 7 });
  });

  it('clamps typed values to the limits', async () => {
    const wrapper = mount(SettingsPage);
    const minutes = wrapper.find<HTMLInputElement>(`${tid('stepper-long_break_min')} input`);
    await minutes.setValue('999');
    expect(saveSettings).toHaveBeenLastCalledWith({ long_break_min: 180 });
    expect(minutes.element.value).toBe('180');

    const cycles = wrapper.find<HTMLInputElement>(`${tid('stepper-cycles')} input`);
    await cycles.setValue('0');
    expect(saveSettings).toHaveBeenLastCalledWith({ cycles_before_long: 1 });
    await cycles.setValue('40');
    expect(saveSettings).toHaveBeenLastCalledWith({ cycles_before_long: 12 });
  });

  it('shows the three presets as radios with the matching one selected', () => {
    const wrapper = mount(SettingsPage);
    const radios = wrapper.findAll<HTMLInputElement>('.presets input[type=radio]');
    expect(radios).toHaveLength(3);
    expect(radios.map((r) => r.element.checked)).toEqual([true, false, false]);
    expect(wrapper.find('.presets').text()).toContain('25 / 5 / 15');
    expect(wrapper.find('.presets').text()).toContain('50 / 10 / 30');
    expect(wrapper.find('.presets').text()).toContain('15 / 3 / 10');
    expect(wrapper.find(tid('preset-custom')).exists()).toBe(false);
  });

  it('selecting a preset sends all three durations in one saveSettings call', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.findAll('.presets input[type=radio]')[1].setValue(true);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledWith({ focus_min: 50, short_break_min: 10, long_break_min: 30 });
    expect(wrapper.findAll<HTMLInputElement>('.presets input[type=radio]').map((r) => r.element.checked))
      .toEqual([false, true, false]);
  });

  it('shows "Personalizzato" for values that match no preset', async () => {
    state.settings.focus_min = 33;
    const wrapper = mount(SettingsPage);
    expect(wrapper.find(tid('preset-custom')).text()).toContain('Personalizzato');
    expect(wrapper.findAll<HTMLInputElement>('.presets input[type=radio]').some((r) => r.element.checked)).toBe(false);
  });

  it('saves the auto-start switches', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-auto-breaks')).setValue(true);
    expect(saveSettings).toHaveBeenLastCalledWith({ auto_start_breaks: true });
    await wrapper.find(tid('switch-auto-focus')).setValue(true);
    expect(saveSettings).toHaveBeenLastCalledWith({ auto_start_focus: true });
  });

  it('explains that durations apply from the next session while one is running', async () => {
    const wrapper = mount(SettingsPage);
    expect(wrapper.find(tid('running-note')).exists()).toBe(false);
    state.timer.status = 'running';
    await flushPromises();
    expect(wrapper.find(tid('running-note')).text()).toContain('prossima sessione');
  });
});

describe('SettingsPage — goal, sounds, appearance', () => {
  it('saves the daily goal preferences', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-ask-goal')).setValue(false);
    expect(savePrefs).toHaveBeenLastCalledWith({ askDailyGoal: false });
    await wrapper.find(`${tid('stepper-default-goal')} button:first-of-type`).trigger('click');
    expect(savePrefs).toHaveBeenLastCalledWith({ defaultGoal: 7 });
  });

  it('saves sound changes as a whole sound object', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-tick')).setValue(true);
    expect(savePrefs).toHaveBeenLastCalledWith({ sound: { ...defaultPrefs().sound, tick: true } });

    await wrapper.find(`${tid('volume-master')} input`).setValue('40');
    expect(savePrefs).toHaveBeenLastCalledWith({ sound: { ...defaultPrefs().sound, tick: true, master: 0.4 } });

    await wrapper.find(`${tid('volume-rain')} input`).setValue('55');
    expect(savePrefs).toHaveBeenLastCalledWith({
      sound: { ...defaultPrefs().sound, tick: true, master: 0.4, ambient: { rain: 0.55, cafe: 0, lofi: 0 } },
    });
  });

  it('previews one-shots and ambient beds', async () => {
    const wrapper = mount(SettingsPage);
    for (const id of ['bell', 'meow', 'tick']) {
      await wrapper.find(tid(`try-${id}`)).trigger('click');
      await flushPromises();
      expect(mocks.audio.play).toHaveBeenLastCalledWith(id, true);
    }
    await wrapper.find(tid('preview-cafe')).trigger('click');
    await flushPromises();
    expect(mocks.audio.previewAmbient).toHaveBeenCalledWith('cafe');
    await wrapper.find(tid('preview-lofi')).trigger('click');
    await flushPromises();
    expect(mocks.audio.previewAmbient).toHaveBeenLastCalledWith('lofi');
    expect(mocks.audio.unlock).toHaveBeenCalledTimes(5);
  });

  it('offers the lo-fi tune under the ambient rows: «A caso» first, then the six tunes', () => {
    const wrapper = mount(SettingsPage);
    const select = wrapper.find<HTMLSelectElement>(tid('lofi-track'));
    expect(select.exists()).toBe(true);
    const options = select.findAll('option');
    expect(options.map((o) => o.element.value)).toEqual(['random', ...LOFI_TRACK_IDS]);
    expect(options.map((o) => o.text())).toEqual([
      t.settings.sound.lofiRandom, ...LOFI_TRACK_IDS.map((id) => t.settings.sound.lofiTracks[id]),
    ]);
    expect(select.element.value).toBe('random');
    // Named by its row's label and described by the note.
    const labelledby = select.attributes('aria-labelledby')!;
    expect(wrapper.element.querySelector(`[id="${labelledby}"]`)?.textContent).toBe(t.settings.sound.lofiTrack);
    const describedby = select.attributes('aria-describedby')!;
    expect(wrapper.element.querySelector(`[id="${describedby}"]`)?.textContent).toBe(t.settings.sound.lofiTrackHint);
    // It comes after the Lofi slider.
    const html = wrapper.html();
    expect(html.indexOf('data-testid="volume-lofi"')).toBeLessThan(html.indexOf('data-testid="lofi-track"'));
  });

  it('saves the lo-fi tune with the rest of the sound prefs, and shows a saved one', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('lofi-track')).setValue('blanket');
    await flushPromises();
    expect(savePrefs).toHaveBeenLastCalledWith({ sound: { ...defaultPrefs().sound, lofiTrack: 'blanket' } });
    expect(wrapper.find<HTMLSelectElement>(tid('lofi-track')).element.value).toBe('blanket');
    await wrapper.find(tid('lofi-track')).setValue('random');
    await flushPromises();
    expect(savePrefs).toHaveBeenLastCalledWith({ sound: { ...defaultPrefs().sound, lofiTrack: 'random' } });
  });

  it('prefs saved before the choice show «A caso»', () => {
    const { lofiTrack: _dropped, ...old } = defaultPrefs().sound;
    state.prefs.sound = old as typeof state.prefs.sound;
    const wrapper = mount(SettingsPage);
    expect(wrapper.find<HTMLSelectElement>(tid('lofi-track')).element.value).toBe('random');
  });

  it('a slider keeps the chosen tune when it saves', async () => {
    state.prefs.sound = { ...defaultPrefs().sound, lofiTrack: 'nap' };
    const wrapper = mount(SettingsPage);
    await wrapper.find(`${tid('volume-lofi')} input`).setValue('30');
    expect(savePrefs).toHaveBeenLastCalledWith({
      sound: { ...defaultPrefs().sound, lofiTrack: 'nap', ambient: { rain: 0, cafe: 0, lofi: 0.3 } },
    });
  });

  it('saves theme and motion from the segmented groups', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find('input[name="pk-theme"][value="dark"]').setValue(true);
    expect(savePrefs).toHaveBeenLastCalledWith({ theme: 'dark' });
    await wrapper.find('input[name="pk-motion"][value="reduced"]').setValue(true);
    expect(savePrefs).toHaveBeenLastCalledWith({ motion: 'reduced' });
  });

  describe('mini window section', () => {
    const s = t.settings.mini;

    it('is not shown where the mini window cannot stay on top', () => {
      mocks.miniSupport.mockReturnValue({ alwaysOnTop: false, allDesktops: false, dock: false });
      const wrapper = mount(SettingsPage);
      expect(wrapper.find(tid('mini-section')).exists()).toBe(false);
    });

    it('shows only the first switch where all desktops is not supported', () => {
      mocks.miniSupport.mockReturnValue({ alwaysOnTop: true, allDesktops: false, dock: false });
      const wrapper = mount(SettingsPage);
      expect(wrapper.find(tid('mini-section')).exists()).toBe(true);
      expect((wrapper.find(tid('switch-mini-on-top')).element as HTMLInputElement).checked).toBe(true);
      expect(wrapper.find(tid('switch-mini-all-desktops')).exists()).toBe(false);
    });

    it('words the second switch for macOS, with the Dock hint when both switches are on', () => {
      const wrapper = mount(SettingsPage);
      const text = wrapper.find(tid('mini-section')).text();
      expect(text).toContain(s.allDesktopsMac);
      expect(text).toContain(s.allDesktopsMacHint);
    });

    it('drops the Dock hint on macOS when the mini is not always on top (the Dock icon stays)', () => {
      state.prefs.mini = { alwaysOnTop: false, allDesktops: true };
      const wrapper = mount(SettingsPage);
      const text = wrapper.find(tid('mini-section')).text();
      expect(text).toContain(s.allDesktopsMac);
      expect(text).not.toContain(s.allDesktopsMacHint);
    });

    it('drops the Dock hint on macOS when the mini is not on every desktop', () => {
      state.prefs.mini = { alwaysOnTop: true, allDesktops: false };
      const wrapper = mount(SettingsPage);
      const text = wrapper.find(tid('mini-section')).text();
      expect(text).toContain(s.allDesktopsMac);
      expect(text).not.toContain(s.allDesktopsMacHint);
    });

    it('words the second switch plainly, without a Dock hint, off macOS', () => {
      mocks.miniSupport.mockReturnValue({ alwaysOnTop: true, allDesktops: true, dock: false });
      const wrapper = mount(SettingsPage);
      const text = wrapper.find(tid('mini-section')).text();
      expect(text).toContain(s.allDesktops);
      expect(text).not.toContain(s.allDesktopsMac);
      expect(text).not.toContain(s.allDesktopsMacHint);
    });

    it('saves each switch together with the other one', async () => {
      const wrapper = mount(SettingsPage);
      await wrapper.find(tid('switch-mini-on-top')).setValue(false);
      expect(savePrefs).toHaveBeenLastCalledWith({ mini: { alwaysOnTop: false, allDesktops: true } });
      Object.assign(state.prefs, defaultPrefs());
      await wrapper.find(tid('switch-mini-all-desktops')).setValue(false);
      expect(savePrefs).toHaveBeenLastCalledWith({ mini: { alwaysOnTop: true, allDesktops: false } });
    });
  });

  it('gives every control an accessible name', () => {
    const wrapper = mount(SettingsPage);
    for (const el of wrapper.findAll('input, button')) {
      const node = el.element as HTMLInputElement | HTMLButtonElement;
      const labelledby = node.getAttribute('aria-labelledby');
      const named =
        !!node.getAttribute('aria-label') ||
        (!!labelledby && !!wrapper.element.querySelector(`[id="${labelledby}"]`)?.textContent?.trim()) ||
        !!node.closest('label')?.textContent?.trim() ||
        (node.tagName === 'BUTTON' && !!node.textContent?.trim());
      expect(named, node.outerHTML).toBe(true);
    }
  });
});

describe('SettingsPage — notifications', () => {
  it('asks for permission and saves when granted', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-notifications')).setValue(true);
    await flushPromises();
    expect(mocks.requestPermission).toHaveBeenCalledTimes(1);
    expect(saveSettings).toHaveBeenCalledWith({ notifications: true });
    expect(wrapper.find(tid('notifications-problem')).exists()).toBe(false);
  });

  it('stays off and explains what to do when permission is denied', async () => {
    mocks.requestPermission.mockImplementation(async () => {
      permissionRef.value = 'denied';
      return 'denied';
    });
    const wrapper = mount(SettingsPage);
    const box = wrapper.find<HTMLInputElement>(tid('switch-notifications'));
    await box.setValue(true);
    await flushPromises();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(box.element.checked).toBe(false);
    expect(state.settings.notifications).toBe(false);
    expect(wrapper.find(tid('notifications-problem')).text()).toContain('bloccate');
  });

  it('a refusal just now is an alert; a block that was already there is plain text tied to the switch', async () => {
    permissionRef.value = 'denied';
    mocks.requestPermission.mockImplementation(async () => 'denied');
    const wrapper = mount(SettingsPage);
    const note = wrapper.find(tid('notifications-problem'));
    expect(note.text()).toContain('bloccate');
    expect(note.attributes('role')).toBeUndefined();
    const box = wrapper.find(tid('switch-notifications'));
    expect(box.attributes('aria-describedby')!.split(' ')).toContain(note.attributes('id'));

    await box.setValue(true);
    await flushPromises();
    expect(wrapper.find(tid('notifications-problem')).attributes('role')).toBe('alert');
  });

  it('says nothing, and describes the switch with its hint alone, when there is no problem', () => {
    permissionRef.value = 'granted';
    state.settings.notifications = true;
    const wrapper = mount(SettingsPage);
    const box = wrapper.find<HTMLInputElement>(tid('switch-notifications'));
    expect(box.element.checked).toBe(true);
    expect(wrapper.find(tid('notifications-problem')).exists()).toBe(false);
    expect(wrapper.find(tid('notifications-permission')).exists()).toBe(false);
    expect(box.attributes('aria-describedby')!.split(' ')).toHaveLength(1);
  });

  describe('the setting is on but this browser was never asked', () => {
    beforeEach(() => { state.settings.notifications = true; });

    it('shows the switch off and explains, without changing what is stored', async () => {
      const wrapper = mount(SettingsPage);
      await flushPromises();
      expect(wrapper.find<HTMLInputElement>(tid('switch-notifications')).element.checked).toBe(false);
      expect(wrapper.find(tid('notifications-permission')).text()).toContain(t.settings.notifications.needsPermission);
      expect(saveSettings).not.toHaveBeenCalled();
      expect(state.settings.notifications).toBe(true);
    });

    it('"Consenti le notifiche" asks; once granted the switch is on and the note goes away', async () => {
      mocks.requestPermission.mockImplementation(async () => {
        permissionRef.value = 'granted';
        return 'granted';
      });
      const wrapper = mount(SettingsPage, { attachTo: document.body });
      await wrapper.find(tid('notifications-allow')).trigger('click');
      await flushPromises();
      expect(mocks.requestPermission).toHaveBeenCalledTimes(1);
      const box = wrapper.find<HTMLInputElement>(tid('switch-notifications'));
      expect(box.element.checked).toBe(true);
      expect(wrapper.find(tid('notifications-permission')).exists()).toBe(false);
      expect(saveSettings).not.toHaveBeenCalled();
      // The button that had the focus is gone: the keyboard is on the switch, not lost.
      expect(document.activeElement).toBe(box.element);
      wrapper.unmount();
    });

    it('when the permission is refused the setting is turned off and the reason is announced', async () => {
      mocks.requestPermission.mockImplementation(async () => {
        permissionRef.value = 'denied';
        return 'denied';
      });
      const wrapper = mount(SettingsPage);
      await wrapper.find(tid('notifications-allow')).trigger('click');
      await flushPromises();
      expect(saveSettings).toHaveBeenCalledWith({ notifications: false });
      expect(wrapper.find(tid('notifications-permission')).exists()).toBe(false);
      const note = wrapper.find(tid('notifications-problem'));
      expect(note.text()).toContain('bloccate');
      expect(note.attributes('role')).toBe('alert');
    });
  });

  it('turns off without asking', async () => {
    state.settings.notifications = true;
    permissionRef.value = 'granted'; // on for real: the switch shows on only with the permission
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-notifications')).setValue(false);
    expect(mocks.requestPermission).not.toHaveBeenCalled();
    expect(saveSettings).toHaveBeenCalledWith({ notifications: false });
  });
});

describe('SettingsPage — a save that fails', () => {
  it('is told once per burst, in Italian, and never becomes an unhandled rejection', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    vi.mocked(saveSettings).mockRejectedValue(new Error('quota'));
    vi.mocked(savePrefs).mockRejectedValue(new Error('quota'));
    const wrapper = mount(SettingsPage);

    await wrapper.find(`${tid('stepper-focus_min')} button:last-of-type`).trigger('click');
    await wrapper.find(tid('switch-auto-breaks')).setValue(true);
    await wrapper.find(tid('switch-ask-goal')).setValue(false);
    await wrapper.find(`${tid('volume-master')} input`).setValue('40');
    await wrapper.find('input[name="pk-theme"][value="dark"]').setValue(true);
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.toast).toHaveBeenCalledTimes(1);
    expect(mocks.toast).toHaveBeenCalledWith(t.settings.saveFailed, 'error');
    expect(error).toHaveBeenCalledTimes(5);
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
    error.mockRestore();
  });

  it('a later failure, after the burst, is told again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(saveSettings).mockRejectedValue(new Error('quota'));
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('switch-auto-breaks')).setValue(true);
    await flushPromises();
    vi.setSystemTime(Date.now() + 10_000);
    await wrapper.find(tid('switch-auto-focus')).setValue(true);
    await flushPromises();
    expect(mocks.toast).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a notification switch whose save fails goes back to off', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(saveSettings).mockRejectedValue(new Error('quota'));
    mocks.requestPermission.mockImplementation(async () => {
      permissionRef.value = 'granted';
      return 'granted';
    });
    const wrapper = mount(SettingsPage);
    const box = wrapper.find<HTMLInputElement>(tid('switch-notifications'));
    await box.setValue(true);
    await flushPromises();
    expect(box.element.checked).toBe(false);
    expect(mocks.toast).toHaveBeenCalledWith(t.settings.saveFailed, 'error');
    vi.restoreAllMocks();
  });
});

describe('SettingsPage — data', () => {
  it('exports with or without settings', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('export')).trigger('click');
    await flushPromises();
    expect(mocks.transfer.exportHistory).toHaveBeenLastCalledWith(true);
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('esportato'), 'success');

    await wrapper.find(tid('include-settings')).setValue(false);
    await wrapper.find(tid('export')).trigger('click');
    await flushPromises();
    expect(mocks.transfer.exportHistory).toHaveBeenLastCalledWith(false);
  });

  it('"Cancella tutto lo storico" asks for confirmation first', async () => {
    const wrapper = mount(SettingsPage);
    expect(wrapper.find(tid('confirm')).exists()).toBe(false);
    await wrapper.find(tid('clear-history')).trigger('click');
    expect(wrapper.find(tid('confirm-message')).text()).toContain('non si può annullare');
    expect(call).not.toHaveBeenCalled();

    await wrapper.find(tid('confirm-no')).trigger('click');
    expect(wrapper.find(tid('confirm')).exists()).toBe(false);
    expect(call).not.toHaveBeenCalled();

    await wrapper.find(tid('clear-history')).trigger('click');
    await wrapper.find(tid('confirm-yes')).trigger('click');
    await flushPromises();
    expect(call).toHaveBeenCalledWith({ type: 'clear_history' }, 'ok');
    expect(refresh).toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('cancellato'), 'success');
  });

  it('import shows the preview report before anything is written, then imports on confirm', async () => {
    mocks.transfer.pickImportFile.mockResolvedValue('FILE');
    mocks.transfer.previewImport.mockResolvedValue(report());
    mocks.transfer.runImport.mockResolvedValue(report({ dry_run: false }));
    const wrapper = mount(SettingsPage, { attachTo: document.body });

    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();

    expect(mocks.transfer.previewImport).toHaveBeenCalledWith('FILE');
    expect(mocks.transfer.runImport).not.toHaveBeenCalled();
    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.attributes('aria-modal')).toBe('true');
    expect(wrapper.find(tid('import-summary')).text()).toBe(
      '132 sessioni nel file: 40 nuove, 3 aggiornate, 85 già presenti, 4 duplicate ignorate, 0 eliminate' +
        ' · 12 obiettivi nuovi, 0 aggiornati, 0 già presenti',
    );
    expect(dialog.text()).toContain('In caso di conflitto vince la modifica più recente');
    expect(dialog.find('input[type=checkbox]').exists()).toBe(false);

    await wrapper.find(tid('import-confirm')).trigger('click');
    await flushPromises();
    expect(mocks.transfer.runImport).toHaveBeenCalledWith('FILE', false);
    expect(refresh).toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('40 sessioni nuove'), 'success');
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('the import preview is a native modal dialog: Cancel has the focus, and closing gives it back to the button', async () => {
    mocks.transfer.pickImportFile.mockResolvedValue('FILE');
    mocks.transfer.previewImport.mockResolvedValue(report());
    const wrapper = mount(SettingsPage, { attachTo: document.body });
    const button = wrapper.find<HTMLButtonElement>(tid('import'));
    button.element.focus();
    await button.trigger('click');
    await flushPromises();

    const dialog = wrapper.find<HTMLDialogElement>('dialog.import-dialog');
    expect(dialog.exists()).toBe(true);
    expect(dialog.element.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(wrapper.find(tid('import-cancel')).element);

    // Esc: the platform fires `cancel`, which the dialog turns into its own way of closing.
    const cancel = new Event('cancel', { cancelable: true });
    dialog.element.dispatchEvent(cancel);
    await flushPromises();
    expect(cancel.defaultPrevented).toBe(true);
    expect(wrapper.find('dialog.import-dialog').exists()).toBe(false);
    expect(document.activeElement).toBe(button.element);
    wrapper.unmount();
  });

  it('Esc and the scrim do nothing while the import is being written', async () => {
    mocks.transfer.pickImportFile.mockResolvedValue('FILE');
    mocks.transfer.previewImport.mockResolvedValue(report());
    let finish: (r: ImportReport) => void = () => {};
    mocks.transfer.runImport.mockReturnValue(new Promise<ImportReport>((resolve) => { finish = resolve; }));
    const wrapper = mount(SettingsPage, { attachTo: document.body });
    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();
    await wrapper.find(tid('import-confirm')).trigger('click');

    const dialog = wrapper.find<HTMLDialogElement>('dialog.import-dialog');
    dialog.element.dispatchEvent(new Event('cancel', { cancelable: true }));
    await dialog.trigger('click');
    await flushPromises();
    expect(wrapper.find('dialog.import-dialog').exists()).toBe(true);

    finish(report({ dry_run: false }));
    await flushPromises();
    expect(wrapper.find('dialog.import-dialog').exists()).toBe(false);
    wrapper.unmount();
  });

  it('a cancelled file picker leaves the keyboard on the Import button', async () => {
    const wrapper = mount(SettingsPage, { attachTo: document.body });
    const button = wrapper.find<HTMLButtonElement>(tid('import'));
    await button.trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(button.element);
    wrapper.unmount();
  });

  it('import with errors shows them and hides the Import button', async () => {
    mocks.transfer.pickImportFile.mockResolvedValue('BAD');
    mocks.transfer.previewImport.mockResolvedValue(report({ sessions_total: 0, errors: ['formato non riconosciuto'] }));
    const wrapper = mount(SettingsPage);

    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();

    expect(wrapper.find('[role="alert"]').text()).toContain('formato non riconosciuto');
    expect(wrapper.find(tid('import-confirm')).exists()).toBe(false);
    expect(wrapper.find(tid('import-summary')).exists()).toBe(false);

    await wrapper.find(tid('import-cancel')).trigger('click');
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(mocks.transfer.runImport).not.toHaveBeenCalled();
  });

  it('offers to apply settings only when the file has them, and respects the choice', async () => {
    mocks.transfer.pickImportFile.mockResolvedValue('WITH');
    mocks.transfer.fileHasSettings.mockReturnValue(true);
    mocks.transfer.previewImport.mockResolvedValue(report());
    mocks.transfer.runImport.mockResolvedValue(report({ dry_run: false }));
    const wrapper = mount(SettingsPage);

    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();
    const box = wrapper.find<HTMLInputElement>('[role="dialog"] input[type=checkbox]');
    expect(box.element.checked).toBe(true);
    await box.setValue(false);
    await wrapper.find(tid('import-confirm')).trigger('click');
    await flushPromises();
    expect(mocks.transfer.runImport).toHaveBeenCalledWith('WITH', false);
  });

  it('cancelling the file picker opens nothing; a read error is shown as a toast', async () => {
    const wrapper = mount(SettingsPage);
    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);

    mocks.transfer.pickImportFile.mockRejectedValue(new Error('Il file è troppo grande (più di 50 MB).'));
    await wrapper.find(tid('import')).trigger('click');
    await flushPromises();
    expect(mocks.toast).toHaveBeenCalledWith('Il file è troppo grande (più di 50 MB).', 'error');
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it('states the privacy promise', () => {
    const text = mount(SettingsPage).text();
    expect(text).toContain('Nessun account');
    expect(text).toContain('restano su questo dispositivo');
  });
});
