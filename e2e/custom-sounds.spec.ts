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
  const ownRows = again.getByRole('list', { name: 'I tuoi miagolii' }).getByRole('listitem');
  await expect(ownRows).toHaveCount(1);
  await expect(ownRows).toContainText('Micio felice');

  // Remove, after the question; the focus lands on the add button (no row left).
  await again.getByRole('button', { name: 'Elimina: Micio felice' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Eliminare «Micio felice»?');
  await expect(dialog).toContainText('Non si può annullare.');
  await dialog.getByRole('button', { name: 'Elimina' }).click();
  await expect(ownRows).toHaveCount(0);
  await expect(again.getByTestId('own-sounds-add')).toBeFocused();
  await expect(again.getByText('Non hai ancora aggiunto suoni.', { exact: false })).toBeVisible();

  await page.reload();
  const after = await openSounds(page);
  await expect(after.getByText('Non hai ancora aggiunto suoni.', { exact: false })).toBeVisible();
});

test('a 7 s sound goes through the trim dialog, by keyboard', async ({ page }) => {
  await openApp(page);
  const group = await openSounds(page);
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'lungo.wav', mimeType: 'audio/wav', buffer: wavFile(7) });
  const dialog = page.getByRole('dialog', { name: 'Taglia «lungo»' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Il suono dura 7,\d s: verranno usati 5 secondi\./);
  const slider = dialog.getByRole('slider', { name: 'Inizio della selezione' });
  await expect(slider).toBeFocused();
  await expect(slider).toHaveAttribute('aria-valuetext', 'da 0,0 s a 5,0 s');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('PageUp');
  await expect(slider).toHaveAttribute('aria-valuetext', 'da 1,2 s a 6,2 s');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /^da 2,\d s a 7,\d s$/);
  await page.keyboard.press('Home');
  // To the buttons by Tab: "Ascolta la selezione" plays without an error, then "Taglia e aggiungi".
  await dialog.getByRole('button', { name: 'Ascolta la selezione' }).focus();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Taglia e aggiungi' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText('Aggiunto «lungo».');
  const row = group.getByRole('list', { name: 'I tuoi miagolii' }).getByRole('listitem');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('5,0 s');

  // Esc on the dialog adds nothing.
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'altro.wav', mimeType: 'audio/wav', buffer: wavFile(6.5, 0.3, 0.3) });
  await expect(page.getByRole('dialog', { name: 'Taglia «altro»' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toHaveCount(1);
});

test('switches, "Solo i miei" and a rename are kept over a reload', async ({ page }) => {
  await openApp(page);
  const group = await openSounds(page);
  const mine = group.getByRole('radio', { name: 'Solo i miei' });
  await expect(mine).toBeDisabled();
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Fufi.wav', mimeType: 'audio/wav', buffer: wavFile(0.9) });
  await expect(toasts(page)).toContainText('Aggiunto «Fufi».');
  await expect(mine).toBeEnabled();
  await mine.check();

  // Rename: Enter saves, the focus goes back to Rinomina.
  await group.getByRole('button', { name: 'Rinomina: Fufi' }).click();
  const field = group.getByRole('textbox', { name: 'Nuovo nome per «Fufi»' });
  await expect(field).toBeFocused();
  await field.fill('Micio   del vicino');
  await page.keyboard.press('Enter');
  await expect(toasts(page)).toContainText('Rinominato in «Micio del vicino».');
  await expect(group.getByRole('button', { name: 'Rinomina: Micio del vicino' })).toBeFocused();

  // One bundled meow off.
  await group.getByText('Miagolii inclusi (15)').click();
  await group.getByRole('switch', { name: 'Miagolio 3' }).uncheck();

  await page.reload();
  const again = await openSounds(page);
  await expect(again.getByRole('radio', { name: 'Solo i miei' })).toBeChecked();
  await expect(again.getByRole('listitem').filter({ hasText: 'Micio del vicino' })).toHaveCount(1);
  await again.getByText('Miagolii inclusi (15)').click();
  await expect(again.getByRole('switch', { name: 'Miagolio 3' })).not.toBeChecked();
  await expect(again.getByRole('switch', { name: 'Miagolio 4' })).toBeChecked();

  // The only sound of the user's off: "Solo i miei" cannot be chosen, "Inclusi e miei" is in effect.
  await again.getByRole('switch', { name: 'Micio del vicino' }).uncheck();
  await expect(again.getByRole('radio', { name: 'Solo i miei' })).toBeDisabled();
  await expect(again.getByRole('radio', { name: 'Inclusi e miei' })).toBeChecked();
  await page.reload();
  const third = await openSounds(page);
  await expect(third.getByRole('switch', { name: 'Micio del vicino' })).not.toBeChecked();
});

test('files dropped on the group are added; a text file is refused', async ({ page }) => {
  await openApp(page);
  const group = await openSounds(page);
  const wav = [...wavFile(0.7)];
  const dataTransfer = await page.evaluateHandle((bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'Trascinato.wav', { type: 'audio/wav' }));
    dt.items.add(new File(['ciao'], 'appunti.txt', { type: 'text/plain' }));
    return dt;
  }, wav);
  const target = group.getByRole('heading', { name: 'I tuoi miagolii' });
  await target.dispatchEvent('dragenter', { dataTransfer });
  await target.dispatchEvent('dragover', { dataTransfer });
  await expect(group.getByText('Rilascia qui i file audio')).toBeVisible();
  await target.dispatchEvent('drop', { dataTransfer });
  await expect(group.getByText('Rilascia qui i file audio')).toBeHidden();
  await expect(toasts(page)).toContainText('«appunti.txt» non è un audio che questo dispositivo sa leggere.');
  await expect(toasts(page)).toContainText('Aggiunto «Trascinato».');
  await expect(group.getByRole('listitem').filter({ hasText: 'Trascinato' })).toHaveCount(1);
  // A file dropped elsewhere on the page does not replace the app.
  const body = page.locator('main');
  await body.dispatchEvent('drop', { dataTransfer });
  await expect(group).toBeVisible();
});

test('export a sound pack, remove the sounds, import it back', async ({ page }) => {
  await openApp(page);
  const group = await openSounds(page);
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Uno.wav', mimeType: 'audio/wav', buffer: wavFile(0.6) });
  await expect(toasts(page)).toContainText('Aggiunto «Uno».');
  await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Due.wav', mimeType: 'audio/wav', buffer: wavFile(1.1) });
  await expect(toasts(page)).toContainText('Aggiunto «Due».');

  const pack = group.getByRole('group', { name: 'Pacchetto di suoni' });
  const [download] = await Promise.all([page.waitForEvent('download'), pack.getByRole('button', { name: 'Esporta i miei suoni' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^pomodoro-paws-suoni-\d{4}-\d{2}-\d{2}\.pks\.json$/);
  const path = await download.path();
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(path, 'utf8');
  const json = JSON.parse(text);
  expect(json.pks).toBe(1);
  expect(json.sounds.map((s: { name: string }) => s.name)).toEqual(['Uno', 'Due']);
  await expect(toasts(page)).toContainText('Esportati 2 suoni.');

  for (const name of ['Uno', 'Due']) {
    await group.getByRole('button', { name: `Elimina: ${name}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
    await expect(group.getByRole('button', { name: `Elimina: ${name}` })).toHaveCount(0);
  }

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pack.getByRole('button', { name: 'Importa suoni…' }).click()]);
  await chooser.setFiles({ name: 'miei.pks.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(toasts(page)).toContainText('Importazione finita: 2 aggiunti, 0 già presenti, 0 scartati.');
  await expect(group.getByRole('list', { name: 'I tuoi miagolii' }).getByRole('listitem')).toHaveCount(2);

  // The same pack again: both already there.
  const [again] = await Promise.all([page.waitForEvent('filechooser'), pack.getByRole('button', { name: 'Importa suoni…' }).click()]);
  await again.setFiles({ name: 'miei.pks.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(toasts(page)).toContainText('Importazione finita: 0 aggiunti, 2 già presenti, 0 scartati.');

  // Not a pack.
  const [bad] = await Promise.all([page.waitForEvent('filechooser'), pack.getByRole('button', { name: 'Importa suoni…' }).click()]);
  await bad.setFiles({ name: 'storico.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"pomodoro-paws"}') });
  await expect(toasts(page)).toContainText('«storico.json» non è un pacchetto di suoni.');
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: the group with a sound passes axe`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    const group = await openSounds(page);
    await group.getByTestId('own-sounds-file').setInputFiles({ name: 'Fufi.wav', mimeType: 'audio/wav', buffer: wavFile(0.8) });
    await expect(group.getByRole('list', { name: 'I tuoi miagolii' }).getByRole('listitem')).toHaveCount(1);
    await group.getByText('Miagolii inclusi (15)').click();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
    const results = await new AxeBuilder({ page }).include('[data-testid="own-sounds"]').withTags(TAGS).analyze();
    const problems = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')}`));
    expect(problems).toEqual([]);
  });

  test(`${theme}: the open trim dialog passes axe`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    const group = await openSounds(page);
    await group.getByTestId('own-sounds-file').setInputFiles({ name: 'lungo.wav', mimeType: 'audio/wav', buffer: wavFile(7) });
    await expect(page.getByRole('dialog', { name: 'Taglia «lungo»' })).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
    const results = await new AxeBuilder({ page }).include('[data-testid="trim-dialog"]').withTags(TAGS).analyze();
    const problems = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')}`));
    expect(problems).toEqual([]);
  });
}
