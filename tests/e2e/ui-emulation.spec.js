import { expect, test } from '@playwright/test';
import { defaultSettings } from '../../src/settings/config.js';
import { buildEntryView } from '../../src/ui/entry-view.js';
import { buildWavFile } from '../fixtures/audio-fixtures.js';
import { buildSampleRecord } from '../fixtures/sample-record.js';

// These checks drive the preview page the way a person does: one press starts
// the recorder and the next press stops it, the entry opens with its readable
// parts first, a check-in stays empty until it is typed, and the page holds its
// contrast and its width in both colour schemes on all three viewports. A check
// that only reads an entry posts its recording through the capture route, so a
// viewport without a microphone still shows one.

const recordTrigger = '#record-trigger';

function browserCanRecord(page) {
  return page.evaluate(() => typeof window.MediaRecorder === 'function'
    && typeof navigator.mediaDevices?.getUserMedia === 'function');
}

async function seedNote(page) {
  const response = await page.request.post('/api/capture', {
    headers: { 'Content-Type': 'audio/wav' },
    data: buildWavFile(),
  });
  expect(response.status()).toBe(200);
  await openPage(page);
  const entry = page.locator('.entry').first();
  await expect(entry).toBeVisible();
  return entry;
}

// The page marks its body as ready once the first payload is drawn, so a check
// never counts entries while the first fetch still runs.
async function openPage(page) {
  await page.goto('/');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
}

function engineEntry(engineName, id, title) {
  const record = buildSampleRecord({ settings: defaultSettings });
  return buildEntryView({
    ...record,
    id,
    title,
    diagnostics: { ...record.diagnostics, engineName },
  });
}

// The vault checks close the worker with a routed answer, so the page keeps the
// clip and offers a retry after a reload, and then let the real worker answer so
// the same clip becomes a record.
const workerRoute = '**/api/worker/jobs**';

async function recordNote(page) {
  const trigger = page.locator(recordTrigger);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(700);
  await trigger.click();
}

test('the page opens on the capture view with a record trigger and a tabular elapsed timer', async ({ page }) => {
  await openPage(page);
  const trigger = page.locator(recordTrigger);
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText('Record a note');
  await expect(trigger).toHaveAttribute('aria-pressed', 'false');
  const timer = page.locator('#elapsed-timer');
  await expect(timer).toBeVisible();
  await expect(timer).toHaveText('00:00.0');
  const numeric = await timer.evaluate((node) => getComputedStyle(node).fontVariantNumeric);
  expect(numeric).toContain('tabular-nums');
  await expect(page.locator('#elapsed-timer')).toHaveAttribute('datetime', 'PT0S');
  await expect(page.locator('#capture-status')).toContainText('Sample transcript in use');
  await expect(page.locator('#capture-status')).toContainText('models folder');
  if (await browserCanRecord(page)) {
    await expect(trigger).toBeEnabled();
  } else {
    await expect(trigger).toBeDisabled();
    await expect(page.locator('#capture-status')).toContainText('This browser cannot reach a microphone');
  }
});

test('the capture band names the speech engine before a note starts and explains why', async ({ page }) => {
  const base = await (await page.request.get('/api/entries')).json();
  const states = [
    {
      presence: { name: 'local-speech', modelWeightsPresent: false, runtimePresent: false },
      label: 'Sample transcript in use',
      reason: 'models folder holds no model file',
    },
    {
      presence: { name: 'local-speech', modelWeightsPresent: true, runtimePresent: true },
      label: 'Local speech engine ready',
      reason: 'speech runtime is on this machine',
    },
    {
      presence: { name: 'local-speech', modelWeightsPresent: true, runtimePresent: false },
      label: 'Local speech engine cannot start',
      reason: 'speech runtime is not on this machine',
    },
  ];
  let current = states[0];
  await page.route('**/api/entries', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify({ ...base, engine: current.presence }),
  }));
  for (const state of states) {
    current = state;
    await openPage(page);
    const status = page.locator('#capture-status');
    await expect(status).toContainText(state.label);
    await expect(status).toContainText(state.reason);
    expect(await status.textContent()).not.toMatch(/transcribed|recognized|recorded words/iu);
  }
});

test('the capture view records a note where a microphone can be reached and says so plainly where it cannot', async ({ page }) => {
  await openPage(page);
  const trigger = page.locator(recordTrigger);
  if (!(await browserCanRecord(page))) {
    await expect(trigger).toBeDisabled();
    await expect(page.locator('#capture-status')).toContainText('This browser cannot reach a microphone');
    return;
  }
  const before = await page.locator('.entry').count();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  await expect(trigger).toHaveText('Stop the note');
  await expect(page.locator('body')).toHaveAttribute('data-recording', 'true');
  await expect(page.locator('#capture-status')).toContainText('Recording the note');
  await expect(page.locator('#elapsed-timer')).not.toHaveText('00:00.0');
  await page.waitForTimeout(700);
  await trigger.click();
  await expect(page.locator('.entry')).toHaveCount(before + 1);
  await expect(trigger).toHaveAttribute('aria-pressed', 'false');
  await expect(trigger).toHaveText('Record a note');
  await expect(trigger).toBeEnabled();
  await expect(page.locator('#capture-status')).toContainText('Saved the note');
  await expect(page.locator('#capture-status')).toContainText('scripted fallback');
  const entry = page.locator('.entry').first();
  await expect(entry.locator('.entry-title')).toHaveText('Bank call mortgage need');
  await expect(entry.locator('.entry-engine')).toHaveAttribute('data-engine-kind', 'sample');
  await expect(entry.locator('.entry-engine-label')).toHaveText('Sample transcript.');
  await expect(entry.locator('.entry-engine-detail')).toContainText('sample rather than your speech');
  const audio = entry.locator('details.entry-details audio');
  const clipResponse = await page.request.get(await audio.getAttribute('src'));
  expect(clipResponse.status()).toBe(200);
  expect(clipResponse.headers()['content-type']).toBe('audio/wav');
  const clip = await clipResponse.body();
  expect(clip.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(clip.subarray(8, 12).toString('ascii')).toBe('WAVE');
  await entry.locator('details.entry-details summary').click();
  await expect(audio).toBeVisible();
});

test('a saved entry leads with the topic line, the preface, and the cleaned words, and holds its source closed', async ({ page }) => {
  const entry = await seedNote(page);
  await expect(entry.locator('.entry-title')).toHaveText('Bank call mortgage need');
  await expect(entry.locator('.entry-engine-label')).toHaveText('Sample transcript.');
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
  await openPage(page);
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

test('a saved entry names the local speech engine or the sample transcript plainly', async ({ page }) => {
  const base = await (await page.request.get('/api/entries')).json();
  const localEntry = engineEntry('local-speech', 'record-local-readout', 'Local engine note');
  const sampleEntry = engineEntry('scripted-worker', 'record-sample-readout', 'Sample engine note');
  await page.route('**/api/entries', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify({ ...base, entries: [localEntry, sampleEntry] }),
  }));
  await openPage(page);
  const local = page.locator('.entry[data-entry-id="record-local-readout"]');
  await expect(local.locator('.entry-engine')).toBeVisible();
  await expect(local.locator('.entry-engine')).toHaveAttribute('data-engine-kind', 'local');
  await expect(local.locator('.entry-engine-label')).toHaveText('Local speech engine.');
  await expect(local.locator('.entry-engine-detail')).toHaveText('The local speech engine read the words of this note.');
  const sample = page.locator('.entry[data-entry-id="record-sample-readout"]');
  await expect(sample.locator('.entry-engine')).toBeVisible();
  await expect(sample.locator('.entry-engine')).toHaveAttribute('data-engine-kind', 'sample');
  await expect(sample.locator('.entry-engine-label')).toHaveText('Sample transcript.');
  await expect(sample.locator('.entry-engine-detail')).toHaveText('The scripted fallback wrote the words of this note, so they are a sample rather than your speech.');
  expect(await sample.locator('.entry-engine-label').textContent()).not.toMatch(/transcribed|recognized|recorded/iu);
});

test('the page holds its reading contrast and its width in light and dark', async ({ page }) => {
  await seedNote(page);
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
        '.entry-engine',
        '.entry-engine-label',
        '.entry-engine-detail',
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
  await openPage(page);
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

test('a note waits in the vault when the worker is closed and lands after a reload and a retry', async ({ page }) => {
  await openPage(page);
  if (!(await browserCanRecord(page))) {
    await expect(page.locator('#vault-section')).toBeHidden();
    return;
  }
  await page.route(workerRoute, (route) => route.fulfill({
    status: 502,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify({
      error: 'The speech worker did not answer.',
      code: 'worker.unreachable',
      keptFileName: null,
    }),
  }));
  const entriesBefore = await page.locator('.entry').count();
  await recordNote(page);
  const section = page.locator('#vault-section');
  await expect(section).toBeVisible();
  await expect(page.locator('.vault-row')).toHaveCount(1);
  await expect(page.locator('.vault-status')).toHaveText('Waiting for the speech worker');
  await expect(page.locator('.vault-detail')).toContainText('did not answer');
  await expect(page.locator('#capture-status')).toContainText('Try this note again');
  await expect(page.locator('.entry')).toHaveCount(entriesBefore);

  await page.reload();
  await expect(section).toBeVisible();
  await expect(page.locator('.vault-row')).toHaveCount(1);
  await expect(page.locator('.vault-detail')).toContainText('did not answer');
  await expect(page.locator('.vault-row button[data-clip-action="retry"]')).toHaveText('Try this note again');
  await expect(page.locator('.vault-row button[data-clip-action="delete"]')).toHaveText('Delete this note');

  await page.unroute(workerRoute);
  await page.locator('.vault-row button[data-clip-action="retry"]').click();
  await expect(page.locator('.entry')).toHaveCount(entriesBefore + 1);
  await expect(page.locator('#capture-status')).toContainText('Saved the note');
  await expect(page.locator('#capture-status')).toContainText('scripted fallback');
  await expect(page.locator('.vault-status')).toHaveText('Saved as a record');
  await expect(page.locator('.vault-row button[data-clip-action="retry"]')).toHaveCount(0);
  await expect(page.locator('.vault-row button[data-clip-action="delete"]')).toHaveText('Delete the browser copy');
});

test('the vault keeps the browser copy of a finished note until the person deletes it', async ({ page }) => {
  await openPage(page);
  if (!(await browserCanRecord(page))) {
    await expect(page.locator('#vault-section')).toBeHidden();
    return;
  }
  const entriesBefore = await page.locator('.entry').count();
  await recordNote(page);
  await expect(page.locator('.entry')).toHaveCount(entriesBefore + 1);
  await expect(page.locator('#capture-status')).toContainText('let go of its copy');
  await expect(page.locator('.vault-status')).toHaveText('Saved as a record');
  await expect(page.locator('.vault-detail')).toContainText('holds the words of this note');

  await page.reload();
  await expect(page.locator('.vault-row button[data-clip-action="delete"]')).toHaveText('Delete the browser copy');
  await expect(page.locator('#vault-section')).toBeVisible();
  await page.locator('.vault-row button[data-clip-action="delete"]').click();
  await expect(page.locator('#vault-section')).toBeHidden();
  await expect(page.locator('.vault-row')).toHaveCount(0);
  await expect(page.locator('#capture-status')).toHaveText('The browser copy of that note is gone.');
  await expect(page.locator('.entry')).toHaveCount(entriesBefore + 1);
  const entry = page.locator('.entry').first();
  await entry.locator('details.entry-details summary').click();
  await expect(entry.locator('details.entry-details')).toContainText('Pipeline notes');
  await expect(entry.locator('details.entry-details')).toContainText('scripted-worker');
});
