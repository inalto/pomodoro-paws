// The update notice in the views (banner on the Timer page, Impostazioni → Aggiornamenti, never
// in the mini window), driven by the real store and controller over a fake adapter.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const platform = vi.hoisted(() => ({ desktop: true }));

vi.mock('@/updates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/updates')>();
  return { ...actual, updatesSupported: () => platform.desktop };
});
vi.mock('@/mini', () => ({
  miniSupported: () => false,
  miniWindowSupport: () => ({ alwaysOnTop: false, allDesktops: false, dock: false }),
  openMini: vi.fn(async () => {}),
}));
vi.mock('@/components/CharacterView.vue', () => ({
  default: { name: 'CharacterView', props: ['config', 'state', 'size', 'interactive', 'label', 'still', 'pip'], template: '<div />' },
}));

import { setBackendForTests } from '@/backend';
import { createFakeBackend, type FakeOverrides } from '@/backend/fake';
import UpdateNotice from '@/components/UpdateNotice.vue';
import { installDialogPolyfill } from '@/components/__tests__/dialogPolyfill';
import { APP_NAME, APP_VERSION, RELEASES_URL } from '@/config';
import { t } from '@/i18n';
import AboutPage from '@/pages/AboutPage.vue';
import MiniPage from '@/pages/MiniPage.vue';
import SettingsPage from '@/pages/SettingsPage.vue';
import TimerPage from '@/pages/TimerPage.vue';
import { __resetForTests, app, initApp } from '@/stores/app';
import { clearToasts } from '@/toast';
import { __resetUpdatesForTests, installUpdates, updateState } from '@/updates';
import { UpdateFailure, type DownloadProgress, type UpdateInfo } from '@/updates/types';

const QUIET = { prefs: { askDailyGoal: false } } satisfies FakeOverrides;
const HOSTILE_NOTES = '<img src=x onerror="alert(1)"> **grassetto** <script>alert(2)</script>\nSeconda riga';

function found(extra: Partial<UpdateInfo> = {}): UpdateInfo {
  return { version: '99.0.0', currentVersion: APP_VERSION, notes: HOSTILE_NOTES, date: null, canInstall: true, ...extra };
}

let finishDownload: () => void = () => {};
let reportProgress: (p: DownloadProgress) => void = () => {};
const adapter = {
  check: vi.fn(async (): Promise<UpdateInfo | null> => found()),
  download: vi.fn((onProgress: (p: DownloadProgress) => void) => new Promise<void>((resolve) => {
    reportProgress = onProgress;
    finishDownload = resolve;
  })),
  cancel: vi.fn(async () => {}),
  install: vi.fn(async () => {}),
  notify: vi.fn(async () => {}),
};

let wrapper: VueWrapper | undefined;
let stopUpdates: () => void = () => {};

beforeAll(installDialogPolyfill);

beforeEach(() => {
  platform.desktop = true;
  for (const fn of Object.values(adapter)) fn.mockClear();
  adapter.check.mockImplementation(async () => found());
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  stopUpdates();
  __resetUpdatesForTests();
  clearToasts();
  __resetForTests();
  setBackendForTests(null);
  vi.restoreAllMocks();
});

async function open(component: object, overrides: FakeOverrides = QUIET): Promise<VueWrapper> {
  setBackendForTests(createFakeBackend(overrides));
  await initApp();
  stopUpdates = installUpdates(adapter);
  wrapper = mount(component, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

/** "Controlla ora", as Impostazioni does it. */
async function checkNow(): Promise<void> {
  const { updates } = await import('@/updates');
  await updates.checkNow();
  await flushPromises();
}

const find = (test: string) => wrapper!.find(`[data-test="${test}"]`);

describe('the banner on the Timer page', () => {
  it('says which version is out, with the product name from config', async () => {
    await open(TimerPage);
    expect(find('update-notice').exists()).toBe(false);
    await checkNow();
    expect(find('update-notice').exists()).toBe(true);
    expect(find('update-notice').text()).toContain(`È disponibile ${APP_NAME} 99.0.0`);
    expect(find('update-now').text()).toBe(t.updates.updateNow);
    expect(find('update-later').text()).toBe(t.updates.later);
    expect(find('update-skip').text()).toBe(t.updates.skip);
  });

  it('shows the release notes as text: nothing in them becomes markup', async () => {
    await open(TimerPage);
    await checkNow();
    const toggle = find('update-notes-toggle');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    const notes = find('update-notes');
    expect(notes.text()).toContain('<img src=x onerror="alert(1)">');
    expect(notes.text()).toContain('**grassetto**');
    expect(notes.find('img').exists()).toBe(false);
    expect(notes.find('script').exists()).toBe(false);
    expect(notes.find('strong').exists()).toBe(false);
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('"Aggiorna ora" with the timer at rest: progress, then the install', async () => {
    await open(TimerPage);
    await checkNow();
    await find('update-now').trigger('click');
    await flushPromises();
    expect(adapter.download).toHaveBeenCalledTimes(1);
    expect(find('update-status').text()).toBe(t.updates.downloading);
    reportProgress({ downloaded: 1024, total: 4096 });
    await flushPromises();
    const bar = find('update-progress');
    expect(bar.attributes('value')).toBe('25');
    expect(find('update-notice').text()).toContain('25%');
    // Unknown size: an indeterminate bar and the megabytes so far.
    reportProgress({ downloaded: 3 * 1_048_576, total: null });
    await flushPromises();
    expect(find('update-progress').attributes('value')).toBeUndefined();
    expect(find('update-notice').text()).toContain('3,0 MB');
    // The keyboard moved from the vanished button to Annulla.
    expect(document.activeElement?.getAttribute('data-test')).toBe('update-cancel');
    finishDownload();
    await flushPromises();
    expect(adapter.install).toHaveBeenCalledTimes(1);
    expect(find('update-status').text()).toBe(t.updates.installing);
  });

  it('"Aggiorna ora" during a session asks first and installs only when the timer is idle', async () => {
    const MIN = 60_000;
    await open(TimerPage, {
      ...QUIET,
      timer: { status: 'running', ends_at_ms: Date.now() + 20 * MIN, remaining_ms: 20 * MIN, session_id: 's', started_at_ms: Date.now() },
    });
    await checkNow();
    await find('update-now').trigger('click');
    await flushPromises();
    const dialog = find('update-defer');
    expect((dialog.element as HTMLDialogElement).open).toBe(true);
    expect(dialog.text()).toContain(t.updates.deferTitle);
    expect(adapter.download).not.toHaveBeenCalled();
    await dialog.find('[data-test="confirm-ok"], .btn-primary').trigger('click');
    await flushPromises();
    expect(adapter.download).toHaveBeenCalledTimes(1);
    finishDownload();
    await flushPromises();
    expect(updateState.phase).toBe('deferred');
    expect(find('update-status').text()).toBe(t.updates.deferred);
    expect(adapter.install).not.toHaveBeenCalled();
    // The user stops the timer: the update goes ahead.
    const { reset } = await import('@/stores/app');
    await reset();
    await flushPromises();
    expect(app.timer.status).toBe('idle');
    expect(adapter.install).toHaveBeenCalledTimes(1);
  });

  it('"Annulla" stops the download and nothing is installed', async () => {
    await open(TimerPage);
    await checkNow();
    await find('update-now').trigger('click');
    await flushPromises();
    await find('update-cancel').trigger('click');
    await flushPromises();
    expect(adapter.cancel).toHaveBeenCalledTimes(1);
    finishDownload();
    await flushPromises();
    expect(adapter.install).not.toHaveBeenCalled();
    expect(find('update-now').exists()).toBe(true);
  });

  it('a failure the user caused is said in Italian, with the download page', async () => {
    adapter.download.mockImplementationOnce(async () => {
      throw new UpdateFailure('bad_signature');
    });
    await open(TimerPage);
    await checkNow();
    await find('update-now').trigger('click');
    await flushPromises();
    expect(find('update-status').text()).toBe(t.updates.errors.bad_signature);
    const link = find('update-download-page');
    expect(link.attributes('href')).toBe(RELEASES_URL);
    expect(link.attributes('target')).toBe('_blank');
    expect(find('update-now').text()).toBe(t.updates.retry);
  });

  it('an install that cannot update itself gets the notice and the download page only', async () => {
    adapter.check.mockImplementation(async () => found({ canInstall: false }));
    await open(TimerPage);
    await checkNow();
    expect(find('update-status').text()).toBe(t.updates.unsupported);
    expect(find('update-now').exists()).toBe(false);
    expect(find('update-download-page').exists()).toBe(true);
  });

  it('"Più tardi" and "Salta questa versione" take the banner away', async () => {
    await open(TimerPage);
    await checkNow();
    await find('update-later').trigger('click');
    await flushPromises();
    expect(find('update-notice').exists()).toBe(false);

    adapter.check.mockImplementation(async () => found({ version: '99.1.0' }));
    await checkNow();
    expect(find('update-notice').exists()).toBe(true);
    await find('update-skip').trigger('click');
    await flushPromises();
    expect(find('update-notice').exists()).toBe(false);
    expect(app.prefs.updates.skippedVersion).toBe('99.1.0');
  });
});

describe('the mini window', () => {
  it('never shows the update notice', async () => {
    await open(MiniPage);
    await checkNow();
    expect(updateState.phase).toBe('available');
    expect(wrapper!.find('[data-test="update-notice"]').exists()).toBe(false);
    expect(wrapper!.text()).not.toContain('99.0.0');
  });
});

describe('Impostazioni → Aggiornamenti', () => {
  it('shows the installed version, the last check and "Controlla ora"', async () => {
    await open(SettingsPage);
    const section = wrapper!.find('[data-testid="updates-section"]');
    expect(section.exists()).toBe(true);
    expect(section.text()).toContain(t.updates.installed(APP_VERSION));
    expect(section.text()).toContain(t.updates.neverChecked);
    const toggle = wrapper!.find('[data-testid="switch-updates"]');
    expect((toggle.element as HTMLInputElement).checked).toBe(true);
    await wrapper!.find('[data-testid="updates-check-now"]').trigger('click');
    await flushPromises();
    expect(adapter.check).toHaveBeenCalledTimes(1);
    expect(section.text()).toContain('Ultimo controllo:');
    expect(wrapper!.find('[data-test="update-notice"]').exists()).toBe(true);
  });

  it('"Hai già la versione più recente" after a check that found nothing', async () => {
    adapter.check.mockImplementation(async () => null);
    await open(SettingsPage);
    await wrapper!.find('[data-testid="updates-check-now"]').trigger('click');
    await flushPromises();
    expect(wrapper!.find('[data-testid="updates-result"]').text()).toBe(t.updates.upToDate);
  });

  it('a manual check that fails says why, with the download page', async () => {
    adapter.check.mockImplementation(async () => {
      throw new UpdateFailure('no_release');
    });
    await open(SettingsPage);
    await wrapper!.find('[data-testid="updates-check-now"]').trigger('click');
    await flushPromises();
    expect(wrapper!.find('[data-testid="updates-result"]').text()).toBe(t.updates.errors.no_release);
    expect(wrapper!.find('[data-testid="updates-download-page"]').attributes('href')).toBe(RELEASES_URL);
  });

  it('switched off: says so, offers no "Controlla ora", and asks nothing', async () => {
    await open(SettingsPage);
    await wrapper!.find('[data-testid="switch-updates"]').setValue(false);
    await flushPromises();
    expect(app.prefs.updates.check).toBe(false);
    expect(wrapper!.find('[data-testid="updates-check-now"]').exists()).toBe(false);
    expect(wrapper!.find('[data-testid="updates-off"]').text()).toBe(t.updates.checkOff);
    await checkNow();
    expect(adapter.check).not.toHaveBeenCalled();
  });

  it('is not there outside the desktop app, and the privacy notes say no data is sent', async () => {
    platform.desktop = false;
    await open(SettingsPage);
    expect(wrapper!.find('[data-testid="updates-section"]').exists()).toBe(false);
    expect(wrapper!.text()).not.toContain(t.settings.data.privacyUpdates);
    wrapper!.unmount();
    wrapper = mount(AboutPage);
    expect(wrapper.text()).toContain('l’app non li invia a nessun server');
  });

  it('the desktop app discloses its one request, in Impostazioni and in Info', async () => {
    await open(SettingsPage);
    expect(wrapper!.text()).toContain(t.settings.data.privacyUpdates);
    wrapper!.unmount();
    wrapper = mount(AboutPage);
    expect(wrapper.text()).not.toContain('l’app non li invia a nessun server');
    expect(wrapper.text()).toContain('L’unica richiesta di rete è il controllo degli aggiornamenti');
  });
});

describe('the component alone', () => {
  it('renders nothing without an update', () => {
    wrapper = mount(UpdateNotice);
    expect(wrapper.find('[data-test="update-notice"]').exists()).toBe(false);
  });
});
