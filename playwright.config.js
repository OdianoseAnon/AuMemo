import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { defaultSettings, loadSettings } from './src/settings/config.js';

// The browser checks drive the preview page in three viewports. They read and
// write their own data root inside the ignored artifact folder, so a run never
// touches the notes that the preview itself reads, and the run starts its own
// server because that server holds the run's data root.

const artifacts = path.join(defaultSettings.dataRoot, defaultSettings.ui.artifactFolder);
const browserDataRoot = path.join(artifacts, 'data');
const settings = loadSettings({ dataRoot: browserDataRoot });
const baseUrl = `http://${settings.ui.host}:${settings.ui.port}`;

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(artifacts, 'html-report'), open: 'never' }],
  ],
  outputDir: path.join(artifacts, 'runs'),
  use: {
    baseURL: baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 13'] } },
  ],
  webServer: {
    command: `node scripts/serve-ui.js ${browserDataRoot}`,
    url: baseUrl,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
