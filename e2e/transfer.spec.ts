import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp } from './helpers';

test('export, clear the history, import: the sessions come back, and a second import finds them already there', async ({ page }, testInfo) => {
  await openApp(page, { goal: 4 });
  await focusAndSkipBreak(page, 'Relazione');
  await focusAndSkipBreak(page, 'Email');

  // Export.
  await goTo(page, 'settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export').click()]);
  expect(download.suggestedFilename()).toBe('pomodoro-kitty-2026-12-09.json');
  const file = testInfo.outputPath('export.json');
  await download.saveAs(file);
  const exported = JSON.parse(await readFile(file, 'utf8')) as { format: string; version: number; sessions: unknown[]; goals: unknown[] };
  expect(exported.format).toBe('pomodoro-kitty');
  expect(exported.version).toBe(1);
  expect(exported.sessions).toHaveLength(2);
  expect(exported.goals).toHaveLength(1);

  // Clear: one click plus a confirmation.
  await page.getByTestId('clear-history').click();
  const confirm = page.locator('dialog[open]');
  await expect(confirm).toContainText('non si può annullare');
  await confirm.locator('[data-test="confirm-ok"]').click();
  await expect(hook(page, 'toast').filter({ hasText: 'Storico cancellato.' })).toBeVisible();
  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(0);
  await expect(page.locator('[role="gridcell"][data-date="2026-12-09"]')).toHaveAttribute('data-level', '0');

  // Import: first a preview that writes nothing, then the merge.
  await goTo(page, 'settings');
  const importFile = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import').click()]);
    await chooser.setFiles(file);
  };
  await importFile();
  const summary = page.getByTestId('import-summary');
  await expect(summary).toContainText('2 sessioni nel file: 2 nuove, 0 aggiornate, 0 già presenti');
  await expect(summary).toContainText('1 obiettivi nuovi');
  await page.getByTestId('import-confirm').click();
  await expect(hook(page, 'toast').filter({ hasText: 'Importazione completata: 2 sessioni nuove' })).toBeVisible();

  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(2);
  await expect(page.locator('.day')).toContainText('2 di 4');
  await expect(page.locator('.day .tasks')).toContainText('Relazione');

  // Importing the same file again changes nothing.
  await goTo(page, 'settings');
  await importFile();
  await expect(summary).toContainText('2 sessioni nel file: 0 nuove, 0 aggiornate, 2 già presenti');
  await expect(summary).toContainText('0 obiettivi nuovi, 0 aggiornati, 1 già presenti');
  await page.getByTestId('import-confirm').click();
  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(2);
});

test('a file that is not an export is refused and nothing changes', async ({ page }) => {
  await openApp(page);
  await focusAndSkipBreak(page, 'Relazione');
  await goTo(page, 'settings');

  const bad = [
    'questo non è JSON',
    JSON.stringify({ format: 'altro', version: 1, exported_at_ms: 0, device_id: 'x', sessions: [], goals: [] }),
    JSON.stringify({ format: 'pomodoro-kitty', version: 99, exported_at_ms: 0, device_id: 'x', sessions: [], goals: [] }),
  ];
  for (const content of bad) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import').click()]);
    await chooser.setFiles({ name: 'storico.json', mimeType: 'application/json', buffer: Buffer.from(content) });
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Questo file non può essere importato');
    await expect(page.getByTestId('import-confirm')).toHaveCount(0);
    await page.getByTestId('import-cancel').click();
    await expect(dialog).toHaveCount(0);
  }

  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(1);
});

test('a file whose preferences are damaged cannot break the app: its sessions arrive, the look stays usable', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'customize');
  await page.getByTestId('surprise').click();
  await goTo(page, 'settings');

  const start = new Date('2026-12-08T10:00:00+01:00').getTime();
  const session = (id: string, at: number) => ({
    id, phase: 'focus', task: 'Importata', planned_ms: 25 * 60_000, actual_ms: 25 * 60_000, started_at_ms: at,
    ended_at_ms: at + 25 * 60_000, completed: true, tz_offset_min: 60, updated_at_ms: at + 25 * 60_000, deleted: false,
    device_id: 'altro',
  });
  // Not preferences at all, then preferences with every part of the wrong kind.
  const damaged: unknown[] = [
    'x', 5, [1, 2],
    { sound: null, background: 5, character: 'x', characterMemory: [], theme: 42 },
    { sound: { ambient: null }, background: { id: 5, color: 5 }, character: null },
  ];
  for (const [index, prefs] of damaged.entries()) {
    const file = {
      format: 'pomodoro-kitty', version: 1, exported_at_ms: start, device_id: 'altro', goals: [],
      sessions: [session(`imp-${index}`, start + index * 60 * 60_000)], prefs,
    };
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import').click()]);
    await chooser.setFiles({ name: 'storico.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await page.getByTestId('import-confirm').click();
    await expect(hook(page, 'toast').filter({ hasText: 'Importazione completata' }).last()).toBeVisible();

    // The app starts again and every page opens.
    await page.reload();
    await expect(page.locator('main h1')).toHaveText('Impostazioni');
    await expect(hook(page, 'fatal')).toHaveCount(0);
    for (const name of ['timer', 'history', 'stats', 'customize', 'settings'] as const) {
      await goTo(page, name);
      await expect(page.locator('main h1')).toBeVisible();
    }
    await expect(page.locator('main h1')).toHaveText('Impostazioni');
  }

  await goTo(page, 'history');
  await page.locator('[role="gridcell"][data-date="2026-12-08"]').click();
  await expect(page.locator('.day .session')).toHaveCount(damaged.length);
});
