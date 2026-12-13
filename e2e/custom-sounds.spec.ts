// "I tuoi miagolii" in the browser build: a WAV made here is added (silences trimmed, kept in
// IndexedDB), listed, played, still there after a reload, then removed. A file that is not audio
// is refused with its message. The group passes an axe scan in both themes. (Nobody listens:
// "Ascolta" is only checked to play without an error.)
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTo, openApp } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

/** A 16-bit stereo WAV at 44.1 kHz: `before` s of silence, `seconds` of a 600 Hz tone, `after` s of silence. */
function wavFile(seconds: number, before = 0.5, after = 0.8): Buffer {
  const rate = 44_100;
  const total = Math.round((before + seconds + after) * rate);
  const data = Buffer.alloc(total * 4);
  const from = Math.round(before * rate);
  const to = from + Math.round(seconds * rate);
  for (let i = from; i < to; i++) {
    const v = Math.round(0.3 * 32767 * Math.sin((2 * Math.PI * 600 * (i - from)) / rate));
    data.writeInt16LE(v, i * 4);
    data.writeInt16LE(v, i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function openSounds(page: Page) {
  await goTo(page, 'settings');
  const group = page.getByRole('group', { name: 'I tuoi miagolii' });
  await expect(group).toBeVisible();
  return group;
}

const toasts = (page: Page) => page.locator('[data-test="toast-list"]');

test('add a sound, listen to it, keep it across a reload, remove it', async ({ page }) => {
  // Count the recorded buffers that start playing, with their length: "Ascolta" must start ours.
  await page.addInitScript(() => {
    const started: number[] = [];
    (window as unknown as { __pkStarted: number[] }).__pkStarted = started;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: [number?, number?, number?]) {
      if (this.buffer && this.buffer.duration > 0.5) started.push(Math.round(this.buffer.duration * 1000));
      return start.apply(this, args);
    };
  });
  await openApp(page);
  const group = await openSounds(page);
  await expect(group.getByText('Non hai ancora aggiunto suoni.', { exact: false })).toBeVisible();

  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Micio_felice.wav', mimeType: 'audio/wav', buffer: wavFile(1.2) });
  await expect(toasts(page)).toContainText('Aggiunto «Micio felice».');
  const list = group.getByRole('list', { name: 'I tuoi miagolii' });
  const row = list.getByRole('listitem');
  await expect(row).toHaveCount(1);
  // The silences around the tone are gone: 1.2 s plus the short pads.
  await expect(row).toContainText('Micio felice');
  await expect(row).toContainText('1,2 s');

  // The same sound again is a duplicate, and nothing is added.
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'copia.wav', mimeType: 'audio/wav', buffer: wavFile(1.2) });
  await expect(toasts(page)).toContainText('Questo suono c’è già: «Micio felice».');
  await expect(row).toHaveCount(1);

  // Not audio: refused with its message.
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'nota.wav', mimeType: 'audio/wav', buffer: Buffer.from('non sono un audio') });
  await expect(toasts(page)).toContainText('«nota.wav» non è un audio che questo dispositivo sa leggere.');

  // Ascolta: decoded from storage and played, no error.
  await group.getByRole('button', { name: 'Ascolta: Micio felice' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pkStarted: number[] }).__pkStarted)).toEqual([1240]);
  await expect(toasts(page)).not.toContainText('Non riesco a riprodurre');

  // Stored for real: still there after a reload.
  await page.reload();
  const again = await openSounds(page);
  await expect(again.getByRole('listitem')).toHaveCount(1);
  await expect(again.getByRole('listitem')).toContainText('Micio felice');

  // Remove, after the question; the focus lands on the add button (no row left).
  await again.getByRole('button', { name: 'Elimina: Micio felice' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Eliminare «Micio felice»?');
  await expect(dialog).toContainText('Non si può annullare.');
  await dialog.getByRole('button', { name: 'Elimina' }).click();
  await expect(again.getByRole('listitem')).toHaveCount(0);
  await expect(again.getByTestId('own-sounds-add')).toBeFocused();
  await expect(again.getByText('Non hai ancora aggiunto suoni.', { exact: false })).toBeVisible();

  await page.reload();
  const after = await openSounds(page);
  await expect(after.getByText('Non hai ancora aggiunto suoni.', { exact: false })).toBeVisible();
});

test('a sound longer than 5 s without its silences is refused', async ({ page }) => {
  await openApp(page);
  const group = await openSounds(page);
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'lungo.wav', mimeType: 'audio/wav', buffer: wavFile(6) });
  await expect(toasts(page)).toContainText(/«lungo\.wav» dura 6,\d s anche senza i silenzi: il massimo è 5 secondi\./);
  await expect(group.getByRole('listitem')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: the group with a sound passes axe`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    const group = await openSounds(page);
    await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Fufi.wav', mimeType: 'audio/wav', buffer: wavFile(0.8) });
    await expect(group.getByRole('listitem')).toHaveCount(1);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
    const results = await new AxeBuilder({ page }).include('[data-testid="own-sounds"]').withTags(TAGS).analyze();
    const problems = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')}`));
    expect(problems).toEqual([]);
  });
}
