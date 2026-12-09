// System notifications when a phase ends.
//
// Browser: the Notification API. This composable shows the notification itself, and only when the page is
// hidden or not focused (otherwise the user is already looking at the timer).
// Tauri: the Rust host shows the notification; here we only handle the permission.
import { computed, readonly, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import { IS_TAURI } from '@/config';
import { notifications as text } from '@/i18n/it/notifications';
import { app, onEvent } from '@/stores/app';
import type { PkEvent } from '@/types';

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const permission = ref<NotificationPermissionState>(
  !IS_TAURI && typeof Notification === 'undefined' ? 'unsupported' : 'default',
);
const supported = computed(() => permission.value !== 'unsupported');

let installed = false;
let offEvent: (() => void) | null = null;

async function readPermission(): Promise<NotificationPermissionState> {
  if (IS_TAURI) {
    try {
      const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
      if (await isPermissionGranted()) return 'granted';
      // The plugin cannot tell "not asked yet" from "refused" without asking: keep a refusal we already saw.
      return permission.value === 'denied' ? 'denied' : 'default';
    } catch {
      return 'unsupported';
    }
  }
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

async function refreshPermission(): Promise<NotificationPermissionState> {
  permission.value = await readPermission();
  return permission.value;
}

/** Ask the user (must be called from a click or a key press). Resolves to the resulting state. */
async function requestPermission(): Promise<NotificationPermissionState> {
  try {
    if (IS_TAURI) {
      const plugin = await import('@tauri-apps/plugin-notification');
      permission.value = (await plugin.isPermissionGranted()) ? 'granted' : await plugin.requestPermission();
    } else if (typeof Notification === 'undefined') {
      permission.value = 'unsupported';
    } else {
      permission.value = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
    }
  } catch (error) {
    console.error('[pk] could not ask for the notification permission', error);
    await refreshPermission();
  }
  return permission.value;
}

/** Title and body of the notification for a finished phase. */
export function notificationContent(event: Extract<PkEvent, { type: 'phase_completed' }>): { title: string; body: string } {
  const next = (event.auto_started ? text.nextStarted : text.next)[event.next_phase];
  const task = event.phase === 'focus' ? event.session.task.trim() : '';
  return {
    title: text.title[event.phase],
    body: task === '' ? next : `${text.task(task)}\n${next}`,
  };
}

function showInBrowser(event: PkEvent): void {
  if (event.type !== 'phase_completed' || !app.settings.notifications) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const { title, body } = notificationContent(event);
  try {
    // The tag makes several open tabs show one notification for the same session, not one each.
    const notification = new Notification(title, { body, tag: `pk-${event.session.id}`, lang: 'it' });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch (error) {
    // Some mobile browsers only allow notifications from a service worker. The sound still plays.
    console.warn('[pk] could not show the notification', error);
  }
}

function onFocus(): void {
  void refreshPermission();
}

/**
 * Notification permission, plus (in the browser) the notification at the end of each phase when
 * `settings.notifications` is on. The listener is installed once per window by the first call.
 */
export function useNotifications(): {
  /** `unsupported` when this device has no notifications. */
  permission: Readonly<Ref<NotificationPermissionState>>;
  supported: ComputedRef<boolean>;
  requestPermission: () => Promise<NotificationPermissionState>;
  refreshPermission: () => Promise<NotificationPermissionState>;
} {
  if (!installed) {
    installed = true;
    if (!IS_TAURI) offEvent = onEvent(showInBrowser);
    // The permission can change in the browser or system settings while the app is open.
    window.addEventListener('focus', onFocus);
    void refreshPermission();
  }
  return { permission: readonly(permission), supported, requestPermission, refreshPermission };
}

/** Tests only. */
export function __resetNotificationsForTests(): void {
  offEvent?.();
  offEvent = null;
  if (installed) window.removeEventListener('focus', onFocus);
  installed = false;
  permission.value = !IS_TAURI && typeof Notification === 'undefined' ? 'unsupported' : 'default';
}
