// Small transient messages. `toast()` can be called from anywhere; ToastHost.vue renders the queue.
import { reactive, readonly } from 'vue';

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

/** At most this many toasts are visible; a new one pushes the oldest out. */
export const MAX_TOASTS = 3;
/**
 * How long a toast stays, in milliseconds. Errors have no clock: they say that something the user
 * asked for did not happen, so they stay until they are closed (or pushed out by newer ones).
 */
export const TOAST_MS: Record<Exclude<ToastKind, 'error'>, number> = { info: 5000, success: 5000 };

const items = reactive<ToastItem[]>([]);
const timers = new Map<number, ReturnType<typeof setTimeout>>();
let nextId = 1;

/** The visible toasts, oldest first. */
export const toasts = readonly(items) as readonly ToastItem[];

/** Remove one toast now. */
export function dismissToast(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
  const index = items.findIndex((item) => item.id === id);
  if (index !== -1) items.splice(index, 1);
}

function stopClock(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

function startClock(item: ToastItem): void {
  stopClock(item.id);
  if (item.kind === 'error') return;
  timers.set(item.id, setTimeout(() => dismissToast(item.id), TOAST_MS[item.kind]));
}

/** Stop the clock of a toast while it is being read (pointer over it, or keyboard focus inside). */
export function pauseToast(id: number): void {
  stopClock(id);
}

/** Start the clock of a paused toast again, from the full duration. */
export function resumeToast(id: number): void {
  const item = items.find((entry) => entry.id === id);
  if (item) startClock(item);
}

/** Show a short message. It goes away by itself, unless it reports an error. */
export function toast(message: string, kind: ToastKind = 'info'): void {
  const text = message.trim();
  if (!text) return;
  // The same message twice in a row would only be read twice: restart its clock instead.
  const last = items[items.length - 1];
  if (last && last.message === text && last.kind === kind) dismissToast(last.id);

  const id = nextId;
  nextId += 1;
  items.push({ id, message: text, kind });
  while (items.length > MAX_TOASTS) dismissToast(items[0].id);
  startClock({ id, message: text, kind });
}

/** Remove every toast (tests, or leaving the app). */
export function clearToasts(): void {
  for (const item of [...items]) dismissToast(item.id);
}
