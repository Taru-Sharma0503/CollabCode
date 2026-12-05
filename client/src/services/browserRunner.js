/**
 * Runs code in the browser of the person who pressed Run, so no server-side sandbox is needed.
 *
 * The program runs in src/sandbox/runner.html, loaded through srcdoc into
 * <iframe sandbox="allow-scripts">. That iframe has an opaque origin: it can't read this app's cookies, storage, DOM or tokens, and
 * its CSP only lets it fetch the Pyodide CDN. Inside it, the program runs in a Worker that is
 * terminated on timeout, output overflow or Stop.
 */

import runnerHtml from '../sandbox/runner.html?raw';

export const BROWSER_LANGUAGES = ['javascript', 'python'];
export const EXECUTION_TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 64 * 1024;
// Backstop if the runner itself stops answering (e.g. the Python runtime download stalls).
const PREPARE_TIMEOUT_MS = 90_000;

let frame = null;
let framePromise = null;
let runCounter = 0;
const runs = new Map(); // runId -> { onOutput, onStatus, resolve, watchdog }

function onMessage(event) {
  if (!frame || event.source !== frame.contentWindow) return;
  const msg = event.data || {};
  const run = runs.get(msg.runId);
  if (!run) return;

  if (msg.type === 'output') {
    run.onOutput?.(msg.stream, msg.chunk);
  } else if (msg.type === 'status') {
    if (msg.status === 'running') {
      // Program started: the runner enforces the time limit, this is only a safety net.
      clearTimeout(run.watchdog);
      run.watchdog = setTimeout(() => resetFrame('The code runner stopped responding.'), EXECUTION_TIMEOUT_MS + 5000);
    }
    run.onStatus?.(msg.status);
  } else if (msg.type === 'done') {
    clearTimeout(run.watchdog);
    runs.delete(msg.runId);
    run.resolve({ status: msg.status, exitCode: msg.exitCode, duration: msg.duration });
  }
}

function resetFrame(reason) {
  for (const [runId, run] of runs) {
    clearTimeout(run.watchdog);
    run.onOutput?.('stderr', `\n[${reason}]\n`);
    run.resolve({ status: 'failed', exitCode: null, duration: null });
    runs.delete(runId);
  }
  frame?.remove();
  frame = null;
  framePromise = null;
}

function getFrame() {
  if (framePromise) return framePromise;

  framePromise = new Promise((resolve, reject) => {
    window.removeEventListener('message', onMessage);
    window.addEventListener('message', onMessage);

    const el = document.createElement('iframe');
    el.setAttribute('sandbox', 'allow-scripts');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('tabindex', '-1');
    el.title = 'Code runner';
    el.style.display = 'none';
    // srcdoc rather than a URL: the page ships inside the app bundle, so it works however the
    // frontend host serves static files, and the sandbox still gives it an opaque origin.
    el.srcdoc = runnerHtml;

    const timer = setTimeout(() => {
      window.removeEventListener('message', onReady);
      el.remove();
      framePromise = null;
      reject(new Error('The code runner failed to load.'));
    }, 15_000);

    function onReady(event) {
      if (event.source !== el.contentWindow || event.data?.type !== 'ready') return;
      clearTimeout(timer);
      window.removeEventListener('message', onReady);
      frame = el;
      resolve(el);
    }
    window.addEventListener('message', onReady);
    document.body.appendChild(el);
  });

  return framePromise;
}

/** Loads the runner ahead of time so the first Run starts faster. */
export function preloadBrowserRunner() {
  getFrame().catch(() => {});
}

/**
 * Runs `code` and streams its output. Returns { runId, done } where `done` resolves with
 * { status, exitCode, duration } once the program ends, times out, fails or is cancelled.
 */
export async function runInBrowser({ language, code, stdin = '', onOutput, onStatus }) {
  if (!BROWSER_LANGUAGES.includes(language)) {
    throw new Error(`Running ${language || 'this'} files isn't supported. Supported languages: JavaScript, Python.`);
  }

  const el = await getFrame();
  const runId = `run-${++runCounter}`;

  const done = new Promise((resolve) => {
    runs.set(runId, {
      onOutput,
      onStatus,
      resolve,
      watchdog: setTimeout(() => resetFrame('The code runner timed out while starting.'), PREPARE_TIMEOUT_MS)
    });
  });

  el.contentWindow.postMessage(
    { type: 'run', runId, language, code, stdin, timeoutMs: EXECUTION_TIMEOUT_MS, maxOutputBytes: MAX_OUTPUT_BYTES },
    '*'
  );

  return { runId, done };
}

export function cancelBrowserRun(runId) {
  if (frame && runs.has(runId)) {
    frame.contentWindow.postMessage({ type: 'cancel', runId }, '*');
  }
}
