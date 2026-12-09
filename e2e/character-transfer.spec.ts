// Characters in and out of the app (Personalizza): add one from a .pkc.json file, choose it, find
// it again after a reload and in the credits, export it, add the export back (it asks to replace),
// remove it. A file with active content, a drawing that would freeze the page or text that would
// flip the text around it is refused. Hostile added characters arriving with a history import are
// dropped (nothing runs, no request leaves the page), the ones already here stay, and the mini view
// draws added characters. The dialogs pass an axe scan in both themes.
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { START, goTo, hook, openApp } from './helpers';

const TEMPLATE = new URL('../src/characters/_template/', import.meta.url);

async function pallinaFile(svgEdit: (svg: string) => string = (svg) => svg): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', TEMPLATE), 'utf8')) as Record<string, unknown>;
  const svg = svgEdit(await readFile(new URL('character.svg', TEMPLATE), 'utf8'));
  const bundle = {
    pkc: 1,
    manifest: { ...manifest, id: 'pallina', name: 'Pallina', author: 'Ada Rossi', license: 'CC-BY-4.0', homepage: 'https://example.com' },
    svg,
    extra: 'dropped',
  };
  return { name: 'pallina.pkc.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle)) };
}

async function chooseFiles(page: Page, files: Parameters<import('@playwright/test').FileChooser['setFiles']>[0]): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('character-add').click()]);
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(files);
}

async function scan(page: Page, where: string): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => {
    const timing = a.effect?.getComputedTiming();
    return a.playState !== 'running' || timing?.iterations === Infinity;
  }));
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const problems = results.violations.flatMap((v) => v.nodes.map((n) => `${v.id} | ${n.target.join(' ')}`));
  expect.soft(problems, `accessibility problems on ${where}`).toEqual([]);
}

test('add a character from a file, choose it, keep it across a reload, export it, remove it', async ({ page }, testInfo) => {
  await openApp(page);
  await goTo(page, 'customize');
  const characters = page.getByRole('radiogroup', { name: 'Personaggio' });
  await expect(characters.getByRole('radio')).toHaveCount(10);

  // A file with active content is refused, with the reasons, and nothing changes.
  await chooseFiles(page, await pallinaFile((svg) => svg.replace('</svg>', '<script>alert(1)</script></svg>')));
  const dialog = page.getByTestId('character-import-dialog');
  await expect(dialog.getByRole('alert')).toContainText('Questo personaggio non può essere aggiunto');
  await expect(dialog.getByRole('alert')).toContainText('<script> is not allowed');
  await expect(page.getByTestId('character-import-confirm')).toHaveCount(0);
  await page.getByTestId('character-import-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(characters.getByRole('radio')).toHaveCount(10);

  // The real file: a preview first, then Aggiungi.
  await chooseFiles(page, await pallinaFile());
  await expect(dialog.getByRole('img', { name: 'Anteprima di Pallina' })).toBeVisible();
  await expect(dialog.getByTestId('character-import-facts')).toContainText('Ada Rossi');
  await expect(dialog.getByTestId('character-import-facts')).toContainText('CC-BY-4.0');
  await expect(dialog.getByTestId('character-import-facts')).toContainText('Animale');
  await page.getByTestId('character-import-confirm').click();
  await expect(hook(page, 'toast').filter({ hasText: 'Pallina è fra i personaggi aggiunti.' })).toBeVisible();

  // It has its own group, and is chosen like any other.
  await expect(characters.getByRole('heading', { name: 'Aggiunti' })).toBeVisible();
  await characters.getByRole('radio', { name: 'Pallina' }).check();
  const stage = page.getByTestId('stage');
  await expect(stage.locator('[data-character]')).toHaveAttribute('data-character', 'pallina');
  // What is drawn is the sanitized artwork, with the engine driving it.
  await expect(stage.locator('svg.pk-root')).toHaveCount(1);
  await page.getByTestId('color-body').locator('label').nth(2).click();

  // A new visit finds it, chosen, on the timer too.
  await goTo(page, 'timer');
  await page.reload();
  await expect(hook(page, 'timer-character').locator('[data-character]')).toHaveAttribute('data-character', 'pallina');
  await goTo(page, 'about');
  await expect(page.getByTestId('imported-character-credits')).toContainText('Pallina — Ada Rossi, licenza CC-BY-4.0');
  await expect(page.getByTestId('character-credits')).not.toContainText('Pallina');
  await goTo(page, 'customize');
  await expect(characters.getByRole('radio', { name: 'Pallina' })).toBeChecked();
  await expect(page.getByTestId('character-count')).toHaveText('Aggiunti: 1 di 24.');

  // Export, as it is: pallina.pkc.json, with only the known fields and the sanitized artwork.
  await page.getByTestId('character-export').click();
  const exportDialog = page.getByTestId('character-export-dialog');
  await expect(exportDialog.getByRole('heading', { name: 'Esporta Pallina' })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-confirm').click()]);
  expect(download.suggestedFilename()).toBe('pallina.pkc.json');
  const file = testInfo.outputPath('pallina.pkc.json');
  await download.saveAs(file);
  const exported = JSON.parse(await readFile(file, 'utf8')) as { pkc: number; manifest: Record<string, unknown>; svg: string };
  expect(Object.keys(exported).sort()).toEqual(['manifest', 'pkc', 'svg']);
  expect(exported.pkc).toBe(1);
  expect(exported.manifest.id).toBe('pallina');
  expect(exported.manifest.homepage).toBeUndefined();
  expect(exported.svg).not.toContain('<!--');
  await expect(hook(page, 'toast').filter({ hasText: 'Personaggio esportato: pallina.pkc.json' })).toBeVisible();

  // The export goes back in cleanly: same id, so it asks to replace.
  await chooseFiles(page, file);
  await expect(page.getByTestId('character-import-replace')).toContainText('Sostituire?');
  await expect(page.getByTestId('character-import-confirm')).toHaveText('Sostituisci');
  await page.getByTestId('character-import-cancel').click();

  // Remove it (it is the active one): back to the cat.
  await page.getByRole('button', { name: 'Rimuovi Pallina' }).click();
  const confirm = page.locator('dialog[open]');
  await expect(confirm).toContainText('Rimuovere Pallina?');
  await confirm.locator('[data-test="confirm-ok"]').click();
  await expect(hook(page, 'toast').filter({ hasText: 'Pallina è stato rimosso.' })).toBeVisible();
  await expect(characters.getByRole('radio')).toHaveCount(10);
  await expect(characters.getByRole('radio', { name: 'Gatto' })).toBeChecked();
  await expect(stage.locator('[data-character]')).toHaveAttribute('data-character', 'cat');
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Personaggio' }).getByRole('radio')).toHaveCount(10);
});

/** Nested `<use>`: about 4 KB asking for ten million shapes. */
function useBomb(): string {
  let defs = '<defs><g id="b0"><path d="M0 0h1" stroke="#000000"/></g>';
  for (let i = 1; i <= 7; i++) defs += `<g id="b${i}">${`<use href="#b${i - 1}"/>`.repeat(10)}</g>`;
  return `${defs}</defs><use href="#b7"/>`;
}

/** Records what would betray active content: a request leaving the app, a dialog, a call to `__pwn`, a CSP report. */
async function watchForActiveContent(page: Page): Promise<{ external: string[]; dialogs: string[]; flags: () => Promise<string[]> }> {
  const external: string[] = [];
  const dialogs: string[] = [];
  // The app is served from localhost (playwright.config.ts); anything else is a request leaving it.
  page.context().on('request', (request) => {
    const url = request.url();
    if (!/^(data|blob):/.test(url) && !url.startsWith('http://localhost:')) external.push(url);
  });
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __flags: string[]; __pwn: (m: unknown) => void };
    w.__flags = [];
    w.__pwn = (m) => w.__flags.push(`ran ${String(m)}`);
    document.addEventListener('securitypolicyviolation', (e) => w.__flags.push(`csp ${e.violatedDirective} ${e.blockedURI}`));
  });
  return { external, dialogs, flags: () => page.evaluate(() => (window as unknown as { __flags: string[] }).__flags.slice()) };
}

test('a file that would freeze the page or flip the text around it is refused at once', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'customize');
  const errors = page.getByTestId('character-import-errors');

  const started = Date.now();
  await chooseFiles(page, await pallinaFile((svg) => svg.replace('</svg>', `${useBomb()}</svg>`)));
  await expect(errors).toContainText('draws more than 2000 elements');
  // Still responsive: the dialog answers, nothing was drawn.
  await page.getByTestId('character-import-cancel').click();
  expect(Date.now() - started).toBeLessThan(10_000);

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('character-add').click()]);
  const rlo = String.fromCharCode(0x202e);
  await chooser.setFiles({
    name: 'x.pkc.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...JSON.parse((await pallinaFile()).buffer.toString()), manifest: {
      ...JSON.parse((await pallinaFile()).buffer.toString()).manifest, author: `${rlo}ossoR adA`,
    } })),
  });
  await expect(errors).toContainText('author contiene caratteri di controllo');
  await page.getByTestId('character-import-cancel').click();
  await expect(page.getByRole('radiogroup', { name: 'Personaggio' }).getByRole('radio')).toHaveCount(10);
});

test('added characters arriving with a history import: only clean ones stay, nothing runs or leaves the page, the mini view draws them', async ({ page, context }) => {
  const watch = await watchForActiveContent(page);
  await openApp(page);
  const good = JSON.parse((await pallinaFile()).buffer.toString()) as { manifest: Record<string, unknown>; svg: string };
  const entry = (id: string, svg: string = good.svg, name = 'Ospite') => ({ manifest: { ...good.manifest, id, name }, svg, addedAtMs: 1 });
  const importedCharacters = {
    ospite: entry('ospite'),
    script: entry('script', good.svg.replace('</svg>', '<script>__pwn("script")</script></svg>')),
    handler: entry('handler', good.svg.replace('<svg ', '<svg onload="__pwn(\'onload\')" ')),
    remote: entry('remote', good.svg.replace('</svg>', '<use href="http://evil.test/a.svg#x"/></svg>')),
    styled: entry('styled', good.svg.replace('</svg>', '<rect width="9" height="9" style="fill:url(http://evil.test/p)"/></svg>')),
    smil: entry('smil', good.svg.replace('</svg>', '<set attributeName="href" to="javascript:__pwn(1)"/></svg>')),
    bomb: entry('bomb', good.svg.replace('</svg>', `${useBomb()}</svg>`)),
    spoof: entry('spoof', good.svg, `${String.fromCharCode(0x202e)}Gatto`),
    markup: entry('markup', good.svg, '<img src=x onerror=__pwn(2)>'),
    cat: entry('cat'),
  };
  const file = {
    format: 'pomodoro-paws', version: 1, exported_at_ms: START.getTime(), device_id: 'altro', goals: [], sessions: [],
    prefs: { importedCharacters, character: { id: 'bomb', colors: {}, variants: {} } },
  };
  // A character added on this device first: applying the settings of the file must not lose it.
  await goTo(page, 'customize');
  await chooseFiles(page, await pallinaFile());
  await page.getByTestId('character-import-confirm').click();
  await expect(page.getByRole('radio', { name: 'Pallina' })).toBeVisible();

  await goTo(page, 'settings');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import').click()]);
  await chooser.setFiles({ name: 'storico.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await page.getByTestId('import-confirm').click();
  await expect(hook(page, 'toast').filter({ hasText: 'Importazione completata' })).toBeVisible();
  await page.reload();

  await goTo(page, 'customize');
  const characters = page.getByRole('radiogroup', { name: 'Personaggio' });
  await expect(characters.getByRole('radio')).toHaveCount(13);
  await expect(characters.getByRole('radio', { name: 'Ospite' })).toHaveCount(1);
  await expect(characters.getByRole('radio', { name: 'Pallina' })).toHaveCount(1);
  // Markup in a name is text, never an element.
  await expect(characters.getByRole('radio', { name: '<img src=x onerror=__pwn(2)>' })).toHaveCount(1);
  await expect(page.locator('main img')).toHaveCount(0);
  // The stored choice pointed at a dropped character: the cat takes its place.
  await expect(page.getByTestId('stage').locator('[data-character]')).toHaveAttribute('data-character', 'cat');

  await characters.getByRole('radio', { name: 'Ospite' }).check();
  const mini = await context.newPage();
  await mini.setViewportSize({ width: 200, height: 200 });
  await mini.goto('/#/mini');
  await expect(mini.locator('[data-test="mini-card"] [data-character]')).toHaveAttribute('data-character', 'ospite');
  await expect(mini.locator('svg.pk-root')).toHaveCount(1);
  // The main window changes character: the mini view follows.
  await characters.getByRole('radio', { name: '<img src=x onerror=__pwn(2)>' }).check();
  await expect(mini.locator('[data-test="mini-card"] [data-character]')).toHaveAttribute('data-character', 'markup');
  await mini.close();

  expect(await watch.flags()).toEqual([]);
  expect(watch.dialogs).toEqual([]);
  expect(watch.external).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('the page with an added character and the import / export dialogs are accessible', async ({ page }) => {
      test.setTimeout(60_000);
      await openApp(page);
      await goTo(page, 'customize');
      await chooseFiles(page, await pallinaFile());
      await expect(page.getByTestId('character-import-facts')).toBeVisible();
      await scan(page, 'the import preview');
      await page.getByTestId('character-import-confirm').click();
      await expect(page.getByRole('radio', { name: 'Pallina' })).toBeVisible();
      await page.getByRole('radio', { name: 'Pallina' }).check();
      await scan(page, 'Personalizza with an added character');

      await page.getByTestId('character-export').click();
      await page.getByTestId('export-custom').check();
      await expect(page.getByTestId('export-name')).toBeVisible();
      await scan(page, 'the export dialog');
      await page.getByTestId('export-cancel').click();

      await chooseFiles(page, { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
      await expect(page.getByTestId('character-import-errors')).toBeVisible();
      await scan(page, 'a refused file');
    });
  });
}
