import { expect, test } from '@playwright/test';

// These checks drive the preview page the way a person does: one press records
// a note, the entry opens with its readable parts first, a check-in stays empty
// until it is typed, and the page holds its contrast and its width in both
// colour schemes on all three viewports.

const recordTrigger = '#record-trigger';

async function saveNote(page) {
  await page.goto('/');
  await page.locator(recordTrigger).click();
  await expect(page.locator('.entry').first()).toBeVisible();
  return page.locator('.entry').first();
}

test('the page opens on the capture view with a record trigger and a tabular elapsed timer', async ({ page }) => {
  await page.goto('/');
  const trigger = page.locator(recordTrigger);
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText('Record a note');
  await expect(trigger).toHaveAttribute('aria-pressed', 'false');
  const timer = page.locator('#elapsed-timer');
  await expect(timer).toBeVisible();
  await expect(timer).toHaveText('00:00.0');
  const numeric = await timer.evaluate((node) => getComputedStyle(node).fontVariantNumeric);
  expect(numeric).toContain('tabular-nums');
  await expect(page.locator('#capture-status')).toContainText('Nothing is recorded yet');
  await expect(page.locator('#elapsed-timer')).toHaveAttribute('datetime', 'PT0S');
});

test('a saved entry leads with the topic line, the preface, and the cleaned words, and holds its source closed', async ({ page }) => {
  const entry = await saveNote(page);
  await expect(entry.locator('.entry-title')).toHaveText('Bank call mortgage need');
  await expect(entry.locator('.entry-preface')).toContainText('I need to call the bank about the mortgage tomorrow.');
  const lines = entry.locator('.transcript .line');
  await expect(lines.first()).toContainText('I need to call the bank about the mortgage tomorrow.');
  await expect(entry.locator('.transcript')).not.toContainText('Um,');
  const details = entry.locator('details.entry-details');
  await expect(details).toHaveJSProperty('open', false);
  await expect(details.locator('audio')).toHaveCount(1);
  await expect(details.locator('audio')).toBeHidden();
  const download = entry.locator('a[data-download="markdown"]');
  await expect(download).toBeVisible();
  await expect(download).toHaveText('Download Markdown');
  await expect(download).toHaveAttribute('download', '');
  await expect(entry.locator('a[data-download="json"]')).toBeVisible();
  const href = await download.getAttribute('href');
  const exported = await page.request.get(href);
  expect(exported.status()).toBe(200);
  expect(exported.headers()['content-disposition']).toContain('attachment; filename="');
  expect(await exported.text()).toContain('Bank call mortgage need');
  await details.locator('summary').click();
  await expect(details.locator('audio')).toBeVisible();
  await expect(details.getByText('Flagged lines')).toBeVisible();
  await expect(details).toContainText('Original transcript');
});

test('a check-in and its tags stay empty until the person types and presses', async ({ page }) => {
  const project = test.info().project.name;
  const date = '2001-01-01';
  const note = `A late lunch and a short night, written in the ${project} viewport.`;
  await page.request.post('/api/check-ins', { data: { date, note: '', tags: [] } });
  await page.goto('/');
  const day = page.locator(`.day[data-date="${date}"]`);
  await expect(day.locator('.day-entries')).toHaveCount(0);
  await expect(day.locator('.checkin-note')).toHaveValue('');
  await expect(day.locator('.checkin-tags button[aria-pressed="true"]')).toHaveCount(0);
  const meal = day.getByRole('button', { name: 'Meal' });
  await expect(meal).toHaveAttribute('aria-pressed', 'false');
  await meal.click();
  await day.locator('.checkin-note').fill(note);
  await day.getByRole('button', { name: 'Save check-in' }).click();
  await expect(page.locator('#timeline-status')).toContainText(`Saved the check-in for ${date}`);
  await page.reload();
  const reloaded = page.locator(`.day[data-date="${date}"]`);
  await expect(reloaded.locator('.checkin-note')).toHaveValue(note);
  await expect(reloaded.getByRole('button', { name: 'Meal' })).toHaveAttribute('aria-pressed', 'true');
});

test('the page holds its reading contrast and its width in light and dark', async ({ page }) => {
  await saveNote(page);
  const reports = {};
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    reports[scheme] = await page.evaluate(() => {
      const channels = (value) => value.match(/[\d.]+/g).slice(0, 3).map(Number);
      const luminance = (rgb) => rgb
        .map((channel) => channel / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      const backdrop = (node) => {
        let current = node;
        while (current) {
          const value = getComputedStyle(current).backgroundColor;
          if (value && !value.startsWith('rgba(0, 0, 0, 0)')) return luminance(channels(value));
          current = current.parentElement;
        }
        return 1;
      };
      const selectors = [
        '.entry-title',
        '.entry-preface',
        '.line',
        '.entry-stamp',
        '.band-note',
        '.capture-note',
        '#record-trigger',
        '#theme-toggle',
        '.entry-actions a',
        '.tag',
      ];
      const ratios = selectors.map((selector) => {
        const node = document.querySelector(selector);
        if (!node) return { selector, ratio: 0 };
        const ink = luminance(channels(getComputedStyle(node).color));
        const background = backdrop(node);
        const high = Math.max(ink, background);
        const low = Math.min(ink, background);
        return { selector, ratio: (high + 0.05) / (low + 0.05) };
      });
      return {
        background: getComputedStyle(document.body).backgroundColor,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ratios,
        bands: ['#capture', '#entries', '#timeline'].filter((selector) => document.querySelector(selector)),
      };
    });
  }
  expect(reports.light.background).not.toBe(reports.dark.background);
  for (const scheme of ['light', 'dark']) {
    const report = reports[scheme];
    expect(report.bands, 'all three bands are on the page').toHaveLength(3);
    expect(report.overflow, `${scheme} horizontal overflow in pixels`).toBeLessThanOrEqual(0);
    for (const entry of report.ratios) {
      expect(entry.ratio, `${scheme} contrast of ${entry.selector}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('the colour control flips the page between the light and the dark setting', async ({ page }) => {
  await page.goto('/');
  const toggle = page.locator('#theme-toggle');
  const readBackground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await readBackground();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', /light|dark/);
  const after = await readBackground();
  expect(after).not.toBe(before);
  await toggle.click();
  expect(await readBackground()).toBe(before);
});
