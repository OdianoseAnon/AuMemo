import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { defaultSettings, loadSettings } from './src/settings/config.js';

// The browser checks drive the preview page in three viewports. Each viewport
// holds a data root and a server of its own inside the ignored artifact folder,
// so a run never touches the notes that the preview itself reads and the three
// viewports run at the same time. The folder names and the wait for a ready
// server come from the settings module beside the other ui values. Each
// viewport reads its model weights from an empty folder under its own data
// root, so a check records through the scripted engine even on a machine that
// holds a speech model.

const ui = defaultSettings.ui;
const artifacts = path.join(defaultSettings.dataRoot, ui.artifactFolder);
const viewports = [
  { name: 'desktop-chromium', device: 'Desktop Chrome' },
  { name: 'mobile-chrome', device: 'Pixel 7' },
  { name: 'mobile-safari', device: 'iPhone 13' },
];

// A machine that runs the checks has no microphone to record from, so the two
// chromium viewports take a fake capture device and grant the permission on
// their own. The mobile Safari viewport records nothing, and the page answers
// with its plain sentence there.
const mediaCheckArguments = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

// A viewport takes the next port after the one the settings hold, so the ports
// stay in one place and two viewports never answer on the same address. The
// worker ports start after the page ports of every viewport, so the page of one
// viewport never shares an address with the worker of another.
const workerPortBase = Math.max(defaultSettings.worker.port, ui.port + viewports.length);
const runs = viewports.map((viewport, index) => {
  const dataRoot = path.join(artifacts, ui.checkDataFolder, viewport.name);
  const settings = loadSettings({
    dataRoot,
    modelRoot: path.join(dataRoot, 'models'),
    ui: { port: ui.port + index },
    worker: { port: workerPortBase + index },
  });
  return {
    ...viewport,
    dataRoot,
    modelRoot: settings.modelRoot,
    port: settings.ui.port,
    workerPort: settings.worker.port,
    url: `http://${settings.ui.host}:${settings.ui.port}`,
  };
});

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  // The checks of one viewport share its data root, so they run in one worker
  // and one spec file, which keeps two pages from writing one data root at the
  // same time. The three viewports hold separate roots, so they run side by side.
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(artifacts, ui.checkReportFolder), open: 'never' }],
  ],
  outputDir: path.join(artifacts, ui.checkRunFolder),
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: runs.map((run) => {
    const device = devices[run.device];
    const media = device.defaultBrowserType === 'chromium' ? { launchOptions: { args: mediaCheckArguments } } : {};
    return { name: run.name, use: { ...device, baseURL: run.url, ...media } };
  }),
  webServer: runs.map((run) => ({
    command: `node scripts/serve-stack.js ${run.dataRoot} ${run.port} ${run.workerPort} ${run.modelRoot}`,
    url: run.url,
    reuseExistingServer: false,
    timeout: ui.checkServerReadyTimeoutMs,
  })),
});
