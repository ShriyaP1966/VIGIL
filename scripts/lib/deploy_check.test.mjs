// node --test scripts/lib/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_URL, formatWait, looksLikeLiveHealth, pollUntil, resolveBaseUrl } from './deploy_check.mjs';

test('base URL: --url wins over VIGIL_URL, which wins over the default', () => {
  assert.equal(resolveBaseUrl(['--url', 'https://vigil-demo.onrender.com/'], { VIGIL_URL: 'https://x.example' }), 'https://vigil-demo.onrender.com');
  assert.equal(resolveBaseUrl([], { VIGIL_URL: ' https://vigil-demo.onrender.com ' }), 'https://vigil-demo.onrender.com');
  assert.equal(resolveBaseUrl([], {}), DEFAULT_URL);
});

test('base URL: path, query and trailing slash are dropped; local http is allowed', () => {
  assert.equal(resolveBaseUrl(['--url', 'https://vigil-demo.onrender.com/graph?assoc=1#x']), 'https://vigil-demo.onrender.com');
  assert.equal(resolveBaseUrl(['--url', 'http://127.0.0.1:4173/']), 'http://127.0.0.1:4173');
});

test('base URL: bad input is refused with a clear message', () => {
  assert.throws(() => resolveBaseUrl(['--url']), /needs a value/);
  assert.throws(() => resolveBaseUrl(['--url', '--edge']), /needs a value/);
  assert.throws(() => resolveBaseUrl(['--url', 'vigil-demo.onrender.com']), /Not a URL/);
  assert.throws(() => resolveBaseUrl(['--url', 'ftp://vigil.example']), /http\(s\)/);
});

// A fake clock: sleep advances time instead of waiting.
const clock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };

test('poll: succeeds at once without sleeping', async () => {
  const c = clock();
  const r = await pollUntil(() => 'yes', { ...c, timeoutMs: 30000 });
  assert.deepEqual(r, { ok: true, value: 'yes', attempts: 1, waitedMs: 0 });
});

test('poll: retries until the content appears and reports how long it waited', async () => {
  const c = clock();
  let calls = 0;
  const r = await pollUntil(() => ++calls >= 5, { ...c, timeoutMs: 30000, intervalMs: 500 });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 5);
  assert.equal(r.waitedMs, 2000);
});

test('poll: gives up after the timeout, never sleeping past it', async () => {
  const c = clock();
  const r = await pollUntil(() => false, { ...c, timeoutMs: 30000, intervalMs: 700 });
  assert.equal(r.ok, false);
  assert.equal(r.waitedMs, 30000);
  assert.equal(r.attempts, 44);                 // 43 full waits of 700 ms (30 100 > 30 000, so the last wait is shortened)
});

test('poll: a throwing probe counts as "not yet"', async () => {
  const c = clock();
  let calls = 0;
  const r = await pollUntil(() => { if (++calls < 3) throw new Error('page not ready'); return true; }, { ...c, intervalMs: 100 });
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 3);
});

test('wait is reported in seconds', () => {
  assert.equal(formatWait(0), '0 s');
  assert.equal(formatWait(1840), '1.8 s');
  assert.equal(formatWait(30000), '30 s');
});

test('health: only an OK JSON {"status":"ok"} looks like a live backend', () => {
  assert.equal(looksLikeLiveHealth({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }), true);
  assert.equal(looksLikeLiveHealth({ status: 404, contentType: 'text/plain', body: 'not found' }), false);          // Vercel
  assert.equal(looksLikeLiveHealth({ status: 200, contentType: 'text/html', body: '<!doctype html>' }), false);     // Render rewrite
  assert.equal(looksLikeLiveHealth({ status: 200, contentType: 'application/json', body: '{"status":"degraded"}' }), false);
  assert.equal(looksLikeLiveHealth({ status: 500, contentType: 'application/json', body: '{"status":"ok"}' }), false);
  assert.equal(looksLikeLiveHealth({ status: 200, contentType: 'application/json', body: 'not json' }), false);
});
