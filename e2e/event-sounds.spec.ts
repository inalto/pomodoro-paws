// "Quale suono" (what plays at the start of a focus and at the end of a break) and the sound pack's
// credits, in the browser build. The choices are kept over a reload; a user sound that is deleted
// leaves its row saying so; a switch that is off is said; the pack names its author and licence;
// the link to the community collection is a normal link that opens outside the app. The group
// passes an axe scan in both themes. (Nobody listens: "Prova" is only checked to play without an error.)
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTo, openApp } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

/** A 16-bit mono WAV at 44.1 kHz: `before` s of silence, `seconds` of a 600 Hz tone, `after` s of silence. */
function wavFile(seconds: number, before = 0.4, after = 0.5): Buffer {
  const rate = 44_100;
  const total = Math.round((before + seconds + after) * rate);
  const data = Buffer.alloc(total * 2);
  const from = Math.round(before * rate);
  const to = from + Math.round(seconds * rate);
  for (let i = from; i < to; i++) {
    data.writeInt16LE(Math.round(0.3 * 32767 * Math.sin((2 * Math.PI * 600 * (i - from)) / rate)), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function openEvents(page: Page) {
  await goTo(page, 'settings');
  const group = page.getByRole('group', { name: 'Quale suono' });
  await expect(group).toBeVisible();
  return group;
}

const toasts = (page: Page) => page.locator('[data-test="toast-list"]');
const start = (page: Page) => page.getByRole('combobox', { name: 'Inizio del focus' });
const breakEnd = (page: Page) => page.getByRole('combobox', { name: 'Fine della pausa' });

test('the choices are kept over a reload, and Prova plays them without an error', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  // Count the recordings that start playing (the bell and the chime are oscillators).
  await page.addInitScript(() => {
    const started: number[] = [];
    (window as unknown as { __pkStarted: number[] }).__pkStarted = started;
    const startSource = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: [number?, number?, number?]) {
      if (this.buffer && !this.loop && this.buffer.duration > 0.2) started.push(Math.round(this.buffer.duration * 1000));
      return startSource.apply(this, args);
    };
  });
  await openApp(page);
  const group = await openEvents(page);

  // What the app did before the choice: the bell, a random meow; "no sound" only for the break.
  await expect(start(page)).toHaveValue('bell');
  await expect(breakEnd(page)).toHaveValue('meow');
  await expect(start(page).locator('option[value="none"]')).toHaveCount(0);
  await expect(breakEnd(page).locator('option[value="none"]')).toHaveCount(1);

  await start(page).selectOption({ label: 'Miagolio 3' });
  await breakEnd(page).selectOption({ label: 'Nessun suono' });
  await expect(start(page)).toHaveValue('bundled:meow-03');

  await group.getByRole('button', { name: 'Prova: Inizio del focus' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pkStarted: number[] }).__pkStarted.length)).toBeGreaterThan(0);
  await group.getByRole('button', { name: 'Prova: Fine della pausa' }).click();
  await expect(toasts(page)).not.toContainText('Non riesco');

  await page.reload();
  await openEvents(page);
  await expect(start(page)).toHaveValue('bundled:meow-03');
  await expect(breakEnd(page)).toHaveValue('none');
  expect(errors).toEqual([]);
});

test('a sound of the user\'s can be chosen; deleting it says what plays instead', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'settings');
  const own = page.getByRole('group', { name: 'I tuoi miagolii' });
  await own.getByTestId('own-sounds-file').setInputFiles({ name: 'Fufi.wav', mimeType: 'audio/wav', buffer: wavFile(0.9) });
  await expect(toasts(page)).toContainText('Aggiunto «Fufi».');

  const group = page.getByRole('group', { name: 'Quale suono' });
  await expect(start(page).locator('optgroup[label="I tuoi suoni"] option')).toHaveText(['Fufi']);
  await start(page).selectOption({ label: 'Fufi' });
  await breakEnd(page).selectOption({ label: 'Fufi' });
  await expect(group.getByText('Il suono scelto non c’è più', { exact: false })).toHaveCount(0);

  await page.reload();
  await openEvents(page);
  await expect(start(page).locator('option:checked')).toHaveText('Fufi');

  // Delete it: both rows keep the choice, show it as gone, and say what plays.
  await page.getByRole('group', { name: 'I tuoi miagolii' }).getByRole('button', { name: 'Elimina: Fufi' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await expect(start(page).locator('option:checked')).toHaveText('Suono non trovato');
  await expect(group.getByText('Il suono scelto non c’è più: suona la campana.')).toBeVisible();
  await expect(group.getByText('Il suono scelto non c’è più: suona un miagolio a caso.')).toBeVisible();
  // Prova still plays something (the default), without an error.
  await group.getByRole('button', { name: 'Prova: Inizio del focus' }).click();
  await expect(toasts(page)).not.toContainText('Non riesco');

  // Choosing again clears the note.
  await start(page).selectOption({ label: 'Campana (come sempre)' });
  await expect(group.getByText('Il suono scelto non c’è più: suona la campana.')).toHaveCount(0);
});

test('a switch that is off is said on its row, and the choice stays usable', async ({ page }) => {
  await openApp(page);
  const group = await openEvents(page);
  await page.getByRole('switch', { name: 'Suono all’inizio del focus' }).uncheck();
  await expect(group.getByText('Ora non suona: «Suono all’inizio del focus» è spento.')).toBeVisible();
  await expect(start(page)).toBeEnabled();
  await page.getByRole('switch', { name: 'Suono a fine sessione' }).uncheck();
  await expect(group.getByText('Ora non suona: «Suono a fine sessione» è spento.')).toBeVisible();
  await page.getByRole('switch', { name: 'Suono all’inizio del focus' }).check();
  await expect(group.getByText('Ora non suona: «Suono all’inizio del focus» è spento.')).toHaveCount(0);
});

test('a pack names its author and licence; the box needs an author', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'settings');
  const own = page.getByRole('group', { name: 'I tuoi miagolii' });
  await own.getByTestId('own-sounds-file').setInputFiles({ name: 'Uno.wav', mimeType: 'audio/wav', buffer: wavFile(0.6) });
  await expect(toasts(page)).toContainText('Aggiunto «Uno».');
  const pack = own.getByRole('group', { name: 'Pacchetto di suoni' });

  // The box without an author: the message, and no file.
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await pack.getByLabel('Le registrazioni sono mie', { exact: false }).check();
  await pack.getByRole('button', { name: 'Esporta i miei suoni' }).click();
  await expect(toasts(page)).toContainText('Per condividere con licenza CC BY 4.0, scrivi il nome dell’autore.');
  await expect(pack.getByLabel('Autore (facoltativo)')).toBeFocused();
  expect(downloads).toBe(0);

  await pack.getByLabel('Autore (facoltativo)').fill('Ada');
  const [download] = await Promise.all([page.waitForEvent('download'), pack.getByRole('button', { name: 'Esporta i miei suoni' }).click()]);
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(await download.path(), 'utf8');
  const json = JSON.parse(text);
  expect(json.pks).toBe(1);
  expect(json.author).toBe('Ada');
  expect(json.license).toBe('CC-BY-4.0');
  expect(json.sounds.map((s: { name: string }) => s.name)).toEqual(['Uno']);

  // Without the box: the author only, no licence.
  await pack.getByLabel('Le registrazioni sono mie', { exact: false }).uncheck();
  const [second] = await Promise.all([page.waitForEvent('download'), pack.getByRole('button', { name: 'Esporta i miei suoni' }).click()]);
  const plain = JSON.parse(readFileSync(await second.path(), 'utf8'));
  expect(plain.author).toBe('Ada');
  expect('license' in plain).toBe(false);

  // Delete and import it back: the report says whose they are.
  await own.getByRole('button', { name: 'Elimina: Uno' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await expect(own.getByRole('button', { name: 'Elimina: Uno' })).toHaveCount(0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pack.getByRole('button', { name: 'Importa suoni…' }).click()]);
  await chooser.setFiles({ name: 'ada.pks.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(toasts(page)).toContainText('Importazione finita: 1 aggiunto, 0 già presenti, 0 scartati. Suoni di «Ada», licenza CC BY 4.0.');
});

test('the link to the community collection is a normal link that opens outside the app', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'settings');
  const link = page.getByTestId('community-sounds-link');
  await expect(link).toHaveAttribute('href', 'https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toContainText('Miagolii della comunità');
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: "Quale suono" and the sound pack pass axe`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await openApp(page);
    await goTo(page, 'settings');
    const own = page.getByRole('group', { name: 'I tuoi miagolii' });
    await own.getByTestId('own-sounds-file').setInputFiles({ name: 'Fufi.wav', mimeType: 'audio/wav', buffer: wavFile(0.8) });
    await expect(own.getByRole('list', { name: 'I tuoi miagolii' }).getByRole('listitem')).toHaveCount(1);
    await start(page).selectOption({ label: 'Fufi' });
    await page.getByRole('switch', { name: 'Suono a fine sessione' }).uncheck();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
    for (const selector of ['[data-testid="event-sounds"]', '[data-testid="sound-pack"]']) {
      const results = await new AxeBuilder({ page }).include(selector).withTags(TAGS).analyze();
      const problems = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')}`));
      expect(problems, selector).toEqual([]);
    }
  });
}
