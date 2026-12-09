// CONTRACT (signatures). TODO(Task 10).
/** True if a mini view can be opened here (Tauri desktop, or a browser with Document Picture-in-Picture). */
export function miniSupported(): boolean { return false; }
/** Open the always-on-top mini view (and hide the main window on desktop). */
export async function openMini(): Promise<void> {}
/** Close the mini view and bring the main window back. */
export async function closeMini(): Promise<void> {}
