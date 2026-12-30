import { startUiServer } from '../ui/ui-server.js';
import { startWorkerServer } from '../worker/worker-server.js';
import { defaultSettings } from '../settings/config.js';
import { AppError } from '../shared/app-error.js';

// The stack runs the two services that the page needs: the page server that
// reads the data root and the speech worker that listens on the loopback
// address alone. The runner checks the worker health path and the entries route
// before it reports ready, and it closes both services in one step, so a check
// or a manual run never leaves a half-open pair behind.

const silentWait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function readServiceJson(url, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, { signal: controller?.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function waitForAnswer({ url, timeoutMs, intervalMs, isReady, wait }) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const answer = await readServiceJson(url, timeoutMs);
    if (isReady(answer)) return answer;
    if (Date.now() >= deadline) return null;
    await wait(intervalMs);
  }
}

// The worker answers ready on its health path once it listens, and the page
// answers with the entries payload once its own listener holds the port.
export async function waitForWorker({ workerUrl, settings = defaultSettings, wait = silentWait }) {
  const answer = await waitForAnswer({
    url: `${workerUrl}${settings.worker.healthPath}`,
    timeoutMs: settings.worker.healthTimeoutMs,
    intervalMs: settings.worker.pollIntervalMs,
    isReady: (payload) => payload?.status === 'ready',
    wait,
  });
  if (!answer) {
    throw new AppError('stack.worker-unhealthy', 'The speech worker did not answer its health check in time.');
  }
  return answer;
}

export async function waitForPage({ uiUrl, settings = defaultSettings, wait = silentWait }) {
  const answer = await waitForAnswer({
    url: `${uiUrl}/api/entries`,
    timeoutMs: settings.ui.checkServerReadyTimeoutMs,
    intervalMs: settings.worker.pollIntervalMs,
    isReady: (payload) => Array.isArray(payload?.entries),
    wait,
  });
  if (!answer) {
    throw new AppError('stack.page-unhealthy', 'The page server did not answer its entries route in time.');
  }
  return answer;
}

export async function startServiceStack({
  settings = defaultSettings,
  uiPort = settings.ui.port,
  workerPort = settings.worker.port,
  segmentsForWindow,
  wait = silentWait,
} = {}) {
  const worker = await startWorkerServer({
    settings,
    port: workerPort,
    host: settings.worker.host,
    segmentsForWindow,
  });
  let page = null;
  try {
    const workerHealth = await waitForWorker({ workerUrl: worker.url, settings, wait });
    const started = await startUiServer({ settings, port: uiPort, host: settings.ui.host, workerUrl: worker.url });
    page = started;
    const pageHealth = await waitForPage({ uiUrl: started.url, settings, wait });
    return {
      uiUrl: started.url,
      workerUrl: worker.url,
      health: Object.freeze({
        worker: Object.freeze(workerHealth),
        pageEntries: pageHealth.entries.length,
      }),
      close: async () => {
        await started.close();
        await worker.close();
      },
    };
  } catch (error) {
    if (page) await page.close();
    await worker.close();
    throw error;
  }
}
