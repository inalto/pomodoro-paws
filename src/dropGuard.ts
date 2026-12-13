// Nothing dropped on the page may be opened in place of the app: a browser (and the desktop app's
// webview, whose own drop handler is off so that the sound section can take files:
// tauri.conf.json, `dragDropEnabled`) would navigate to a dropped file, and to a dropped link
// (`text/uri-list`, say an address dragged from a browser). A drop zone calls preventDefault()
// itself; text dropped in a text field is left to the field (it only inserts it); everything else
// is refused, with the "not allowed" cursor. The host also refuses any navigation away from the
// app (src-tauri/src/windows.rs, `is_app_page`).

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/** An input, a textarea or an editable element: where a dropped text is inserted. */
function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])') !== null;
}

function refuse(event: DragEvent): void {
  if (event.defaultPrevented) return;
  if (!hasFiles(event) && inTextField(event.target)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
}

/** Install once, at startup. Returns an uninstall function (tests). */
export function installDropGuard(target: Window = window): () => void {
  target.addEventListener('dragover', refuse);
  target.addEventListener('drop', refuse);
  return () => {
    target.removeEventListener('dragover', refuse);
    target.removeEventListener('drop', refuse);
  };
}
