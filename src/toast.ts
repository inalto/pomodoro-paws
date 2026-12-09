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
/** How long a toast stays, in milliseconds. Errors stay longer. */
export const TOAST_MS: Record<ToastKind, number> = { info: 5000, success: 5000, error: 8000 };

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

/** Show a short message. It goes away by itself. */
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
  timers.set(id, setTimeout(() => dismissToast(id), TOAST_MS[kind]));
}

/** Remove every toast (tests, or leaving the app). */
export function clearToasts(): void {
  for (const item of [...items]) dismissToast(item.id);
}
