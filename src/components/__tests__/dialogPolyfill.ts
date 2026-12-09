// TEST HELPER. jsdom knows <dialog> and its `open` attribute but not showModal() / show() / close().
// This adds just enough for component tests: the attribute, and the `close` event. It does not
// trap focus or turn Esc into a `cancel` event (tests dispatch `cancel` themselves, which is what
// the platform does on Esc).
type DialogMethods = { showModal: () => void; show: () => void; close: () => void };

export function installDialogPolyfill(): void {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & DialogMethods;
  if (typeof proto.showModal === 'function') return;
  const open = function open(this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
  proto.showModal = open;
  proto.show = open;
  proto.close = function close(this: HTMLDialogElement): void {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
