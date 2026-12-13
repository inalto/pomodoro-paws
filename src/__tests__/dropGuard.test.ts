// Files, links and text dropped outside a drop zone (or, for text, a text field) are refused
// instead of being opened in place of the app.
import { afterEach, describe, expect, it } from 'vitest';
import { installDropGuard } from '@/dropGuard';

function drag(type: string, types: string[]): Event & { dataTransfer: { types: string[]; dropEffect: string } } {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types, dropEffect: 'copy' } });
  return event as Event & { dataTransfer: { types: string[]; dropEffect: string } };
}

let uninstall: (() => void) | null = null;
afterEach(() => uninstall?.());

describe('drop guard', () => {
  it('refuses files dragged over or dropped on the page', () => {
    uninstall = installDropGuard(window);
    for (const type of ['dragover', 'drop']) {
      const event = drag(type, ['Files']);
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(event.dataTransfer.dropEffect).toBe('none');
    }
  });

  it('leaves a drop zone\'s own answer alone', () => {
    uninstall = installDropGuard(window);
    const zone = document.createElement('div');
    document.body.appendChild(zone);
    zone.addEventListener('dragover', (event) => event.preventDefault());
    const accepted = drag('dragover', ['Files']);
    zone.dispatchEvent(accepted);
    expect(accepted.dataTransfer.dropEffect).toBe('copy');
    zone.remove();
  });

  it('refuses a link or text dropped on the page: the window would load it in place of the app', () => {
    uninstall = installDropGuard(window);
    for (const types of [['text/uri-list', 'text/plain'], ['text/plain'], ['text/html']]) {
      for (const type of ['dragover', 'drop']) {
        const event = drag(type, types);
        document.body.dispatchEvent(event);
        expect(event.defaultPrevented, `${type} ${types}`).toBe(true);
        expect(event.dataTransfer.dropEffect).toBe('none');
      }
    }
  });

  it('leaves text dropped in a text field to the field (but never files)', () => {
    uninstall = installDropGuard(window);
    const input = document.createElement('input');
    const area = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editable.appendChild(inner);
    const frozen = document.createElement('div');
    frozen.setAttribute('contenteditable', 'false');
    document.body.append(input, area, editable, frozen);
    for (const target of [input, area, inner]) {
      const text = drag('drop', ['text/uri-list', 'text/plain']);
      target.dispatchEvent(text);
      expect(text.defaultPrevented).toBe(false);
      const files = drag('drop', ['Files']);
      target.dispatchEvent(files);
      expect(files.defaultPrevented).toBe(true);
    }
    const refused = drag('drop', ['text/plain']);
    frozen.dispatchEvent(refused);
    expect(refused.defaultPrevented).toBe(true);
    for (const el of [input, area, editable, frozen]) el.remove();
  });
});
