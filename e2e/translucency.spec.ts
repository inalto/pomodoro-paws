// See-through windows (src/translucency.ts). The browser build cannot be see-through, so it must not
// offer the option. The stylesheet behind the option is the same in every build, though, and is
// checked here in Chromium (the engine of WebView2): with the main window at its lowest setting,
// no text may lie on the faded page, and every text keeps AA over a black and over a white desktop.
import { expect, test, type Page } from '@playwright/test';
import { goTo, openApp } from './helpers';

const PAGES = ['timer', 'history', 'stats', 'customize', 'settings', 'about'] as const;

/** What the desktop app on Windows sets at 30 % (useTranslucency). */
async function lowestSetting(page: Page): Promise<void> {
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset.translucent = 'true';
    root.style.setProperty('--pk-bg-opacity', '0.3');
    root.style.setProperty('--pk-surface-mix', '92%');
  });
  // The page colour fades out with the usual colour transition: wait for its end.
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
}

/**
 * Every visible text on the page, with the colour it is drawn in and how opaque the stack of
 * backgrounds right behind it is (BackgroundLayer, html and body excluded: they are the faded page).
 */
async function texts(page: Page) {
  return page.evaluate(() => {
    const alphaOf = (color: string): number => {
      const m = /rgba?\(([^)]+)\)/.exec(color);
      if (!m) return color === 'transparent' ? 0 : 1;
      const parts = m[1].split(/[\s,/]+/).filter(Boolean);
      return parts.length >= 4 ? Number(parts[3]) : 1;
    };
    const out: { text: string; color: string; cover: number; where: string }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      const el = node.parentElement;
      if (!text || !el) continue;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      // Not drawn: hidden, closed dialogs, visually hidden labels for screen readers.
      if (rect.width <= 1 || rect.height <= 1 || style.visibility === 'hidden' || el.closest('[aria-hidden="true"], dialog:not([open])')) continue;
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      let clear = 1;
      for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
        clear *= 1 - alphaOf(getComputedStyle(at).backgroundColor);
      }
      out.push({ text: text.slice(0, 40), color: style.color, cover: 1 - clear, where: el.className.toString() || el.tagName });
    }
    return out;
  });
}

test('the browser build offers no transparency and is never see-through', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'customize');
  await expect(page.getByRole('heading', { name: 'Sfondo' })).toBeVisible();
  await expect(page.getByTestId('translucency')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: /Opacità/ })).toHaveCount(0);
  await expect(page.getByText('Trasparenza')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-translucent', /.*/);
});

for (const width of [420, 1280]) {
  test(`at the lowest setting no text lies on the faded page (${width} px wide)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openApp(page);
    await lowestSetting(page);
    for (const name of PAGES) {
      await goTo(page, name);
      const bare = (await texts(page)).filter((t) => t.cover < 0.915);
      expect(bare, `${name}: texts without a surface of at least 92 % behind them`).toEqual([]);
    }
  });
}

const luminance = ([r, g, b]: number[]) => {
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** A screenshot of the page with its alpha, laid over a black and over a white desktop the way the
 *  compositor does it; returns the colour seen at each of `points` (CSS pixels) over each desktop. */
async function overDesktops(page: Page, points: Record<string, { x: number; y: number }>) {
  const shot = await page.screenshot({ omitBackground: true });
  return page.evaluate(async ({ png, points }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const scale = img.width / window.innerWidth;
    const result: Record<string, Record<string, number[]>> = {};
    for (const desktop of ['black', 'white']) {
      const canvas = new OffscreenCanvas(img.width, img.height);
      const g = canvas.getContext('2d')!;
      g.fillStyle = desktop;
      g.fillRect(0, 0, img.width, img.height);
      g.drawImage(img, 0, 0);
      result[desktop] = Object.fromEntries(Object.entries(points).map(([key, p]) =>
        [key, [...g.getImageData(Math.round(p.x * scale), Math.round(p.y * scale), 1, 1).data.slice(0, 3)]]));
    }
    return result;
  }, { png: shot.toString('base64'), points });
}

// The mini window: the transparent 180 × 180 page, as the desktop app shows it with the panel at 0 %
// (what MiniPage sets for it; the browser build itself never offers the option). The panel goes, the
// desktop shows through it; the time and the phase keep their plate and AA over black and over white.
for (const theme of ['light', 'dark'] as const) {
  test(`mini window, panel at 0 %: the time and the phase keep AA on their plate over black and over white (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 180, height: 180 });
    await page.clock.install({ time: new Date('2026-12-09T09:00:00+01:00') });
    await page.goto('/#/mini');
    const card = page.locator('[data-test="mini-card"]');
    await expect(card).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await card.evaluate((el: HTMLElement) => {
      el.classList.add('is-translucent');
      el.style.setProperty('--pk-panel', '0');
      el.style.setProperty('--pk-readout', '0.92');
    });
    await expect(card).toHaveClass(/is-translucent/);
    const layers = await page.evaluate(() => {
      const card = document.querySelector('[data-test="mini-card"]')!;
      const readout = document.querySelector('[data-test="mini-readout"]')!;
      return {
        card: getComputedStyle(card).backgroundColor,
        panel: getComputedStyle(document.querySelector('[data-test="mini-panel"]')!).opacity,
        plate: getComputedStyle(readout, '::before').opacity,
      };
    });
    expect(layers).toEqual({ card: 'rgba(0, 0, 0, 0)', panel: '0', plate: '0.92' });

    const spots = await page.evaluate(() => {
      const box = document.querySelector('[data-test="mini-readout"]')!.getBoundingClientRect();
      const color = (test: string) => getComputedStyle(document.querySelector(`[data-test="${test}"]`)!).color;
      return {
        // Inside the plate, beside the text (the plate reaches 3vmin, about 5 px, past the readout).
        plate: { x: box.left - 2, y: box.top + box.height / 2 },
        // The panel, away from the character, the ring and the readout.
        panel: { x: 16, y: 60 },
        time: color('mini-time'),
        phase: color('mini-phase'),
      };
    });
    const seen = await overDesktops(page, { plate: spots.plate, panel: spots.panel });
    // The panel is gone: the desktop shows through it as it is.
    expect(ratio(seen.black.panel, seen.white.panel), JSON.stringify(seen)).toBeGreaterThan(15);
    for (const desktop of ['black', 'white']) {
      for (const text of ['time', 'phase'] as const) {
        const rgb = spots[text].match(/\d+/g)!.slice(0, 3).map(Number);
        expect(ratio(rgb, seen[desktop].plate), `${text} over ${desktop}: ${seen[desktop].plate}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`at the lowest setting the page fades and the texts keep AA over black and over white (${theme})`, async ({ page }) => {
    await openApp(page);
    await goTo(page, 'settings');
    await lowestSetting(page);
    // As the theme switch does (useTheme): only the attribute changes.
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.card')!).backgroundColor))
      .toBe(theme === 'dark' ? 'color(srgb 0.14902 0.180392 0.235294 / 0.92)' : 'color(srgb 1 0.980392 0.94902 / 0.92)');
    // Where to sample: a spot of the page with nothing on it, a spot of the first card where no letter
    // is drawn (its padding), and the plate just right of the page title (its spread).
    const spots = await page.evaluate(() => {
      const card = document.querySelector('.card')!.getBoundingClientRect();
      const title = document.querySelector('.page-title')!.getBoundingClientRect();
      return {
        page: { x: window.innerWidth - 24, y: window.innerHeight / 2 },
        card: { x: card.left + 6, y: card.top + card.height / 2 },
        plate: { x: title.right + 4, y: title.top + title.height / 2 },
        // The faintest text colour of the page.
        text: getComputedStyle(document.querySelector('.card .setting-hint, .card .muted')!).color,
      };
    });
    const textRgb = spots.text.match(/\d+/g)!.slice(0, 3).map(Number);
    // The page as a transparent window hands it to the compositor (alpha included), laid over a black
    // and over a white desktop the way the compositor does it.
    const seen = await overDesktops(page, { page: spots.page, card: spots.card, plate: spots.plate });
    // The page itself is see-through: black and white show through it…
    expect(ratio(seen.black.page, seen.white.page), JSON.stringify(seen)).toBeGreaterThan(3);
    // …while the faintest text keeps 4.5:1 on cards and plates over both.
    for (const desktop of ['black', 'white']) {
      for (const spot of ['card', 'plate']) {
        expect(ratio(textRgb, seen[desktop][spot]), `${spot} over ${desktop}: ${seen[desktop][spot]}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}
