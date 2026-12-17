// Pure helpers for scripts/check_deployed.mjs (tested by deploy_check.test.mjs with `node --test scripts/lib/`).

export const DEFAULT_URL = 'https://vigil-demo-eta.vercel.app';

/**
 * The site to check: `--url <base>` wins, then the VIGIL_URL environment variable, then DEFAULT_URL.
 * Must be http(s); a trailing slash and any path, query or fragment are dropped (the checks add their own paths).
 */
export function resolveBaseUrl(argv = [], env = {}, fallback = DEFAULT_URL) {
  const i = argv.indexOf('--url');
  const fromArg = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && (!fromArg || fromArg.startsWith('--'))) throw new Error('--url needs a value, e.g. --url https://vigil-demo.onrender.com');
  const raw = (fromArg ?? env.VIGIL_URL ?? fallback ?? '').trim();
  let u;
  try { u = new URL(raw); } catch { throw new Error(`Not a URL: "${raw}"`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`Use an http(s) URL, not "${raw}"`);
  return `${u.protocol}//${u.host}`;
}

/**
 * Call `probe` until it returns a truthy value or `timeoutMs` has passed (the first call is always made).
 * Returns { ok, value, attempts, waitedMs } so the caller can report how long it waited.
 * `now` and `sleep` are injectable for tests.
 */
export async function pollUntil(probe, { timeoutMs = 30000, intervalMs = 500, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const start = now();
  let attempts = 0;
  let value;
  for (;;) {
    attempts += 1;
    try { value = await probe(); } catch { value = undefined; }
    const waitedMs = now() - start;
    if (value) return { ok: true, value, attempts, waitedMs };
    if (waitedMs >= timeoutMs) return { ok: false, value, attempts, waitedMs };
    await sleep(Math.min(intervalMs, Math.max(0, timeoutMs - waitedMs)));
  }
}

/** "1.2 s" / "0 s": how a wait is reported. */
export const formatWait = ms => `${(Math.round(ms / 100) / 10).toFixed(1).replace(/\.0$/, '')} s`;

/**
 * True when a response from the site's own /api/v1/health would make the app think a backend is there: an OK JSON
 * body with status "ok". A static host must not do that, whether it answers 404 (Vercel) or index.html (Render).
 */
export function looksLikeLiveHealth({ status, contentType = '', body = '' }) {
  if (status < 200 || status >= 300 || !/json/i.test(contentType)) return false;
  try { return JSON.parse(body)?.status === 'ok'; } catch { return false; }
}
