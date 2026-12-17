// Captures the README screenshots from a running site (the live Vercel demo by default) with headless Edge/Chrome
// over the DevTools protocol, no dependencies. Synthetic data only. Each image is kept under 200 KB (PNG when it fits,
// if needed with 5- or 4-bit colour and a level-9 re-deflate; otherwise JPEG at a lower quality).
//
//   node scripts/capture_screenshots.mjs --edge "<msedge.exe>" --profile <empty temp dir> [--url https://vigil-demo-eta.vercel.app] [--out docs/screenshots]
//        [--theme dark|light] [--suffix -light] [--only 01-overview,03-graph-and-evidence-inspector]
// --theme stores the theme before every page load; --suffix is added to every file name; --only limits the shots.
// --max sets the per-file byte budget (default 200000); --keep-ext keeps the format of a file that already exists;
// --format webp writes WebP instead of PNG/JPEG.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';

/** Re-deflates a PNG's image data at zlib level 9 (Chromium writes it with fast settings). Pixels are unchanged. */
function recompressPng(buf) {
  const chunks = []; const idat = [];
  for (let p = 8; p < buf.length;) {
    const len = buf.readUInt32BE(p); const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IDAT') idat.push(data); else chunks.push({ type, data });
    p += 12 + len;
  }
  const deflated = zlib.deflateSync(zlib.inflateSync(Buffer.concat(idat)), { level: 9, memLevel: 9, strategy: zlib.constants.Z_FILTERED });
  if (deflated.length >= Buffer.concat(idat).length) return buf;
  const chunk = (type, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const parts = [buf.subarray(0, 8)];
  for (const c of chunks) { if (c.type === 'IEND') parts.push(chunk('IDAT', deflated)); parts.push(chunk(c.type, c.data)); }
  return Buffer.concat(parts);
}

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('url', 'https://vigil-demo-eta.vercel.app').replace(/\/$/, '');
const out = path.resolve(arg('out', 'docs/screenshots'));
const edgeExe = arg('edge'); const profile = arg('profile'); const port = Number(arg('port', '9555'));
const MAX = Number(arg('max', '200000'));          // per-file byte budget (never above 200 KB)
const FORMAT = arg('format', 'auto');             // auto: PNG when it fits, else JPEG; webp: WebP at the highest quality that fits
const KEEP_EXT = process.argv.includes('--keep-ext'); // reuse an existing file's format, so a retake replaces it in place
const THEME = arg('theme', 'dark');
const SUFFIX = arg('suffix', '');
const ONLY = arg('only', '') ? new Set(arg('only').split(',')) : null;
fs.mkdirSync(out, { recursive: true });

const edge = spawn(edgeExe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 80; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some(t => t.type === 'page')) break; } catch {}
  await new Promise(r => setTimeout(r, 250));
}
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await ev(expr)) return true; } catch {} await sleep(200); } return false; };
const goto = async (p) => { await send('Page.navigate', { url: base + p }); await sleep(400); await waitFor("document.readyState==='complete' && !!document.querySelector('#root > *')"); await sleep(1500); };
const click = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return false; e.click(); return true;})()`);

async function shoot(name, w, h, mobile = false) {
  if (ONLY && !ONLY.has(name)) return true;
  name = name + SUFFIX;
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await sleep(400);
  if (FORMAT === 'webp') {
    let img; let file = `${name}.webp`;
    for (const q of [85, 78, 70, 62, 55]) {
      img = Buffer.from((await send('Page.captureScreenshot', { format: 'webp', quality: q })).result.data, 'base64');
      if (img.length <= MAX) break;
    }
    fs.writeFileSync(path.join(out, file), img);
    console.log(`${img.length <= MAX ? 'OK  ' : 'BIG '} ${file} ${img.length} bytes`);
    return img.length <= MAX;
  }
  const existing = KEEP_EXT ? ['png', 'jpg'].find(x => fs.existsSync(path.join(out, `${name}.${x}`))) : undefined;
  let png = Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
  let file = `${name}.png`;
  for (const mask of [0xF8, 0xF0]) {
    if (existing !== 'png' || png.length <= MAX) break;
    // Must stay a PNG (so a retake replaces the file in place) but is over budget: fewer colour levels per channel
    // (5 bits, then 4) in a canvas, then a level-9 re-deflate.
    const b64 = await ev(`(async()=>{const img=new Image(); img.src='data:image/png;base64,${png.toString('base64')}'; await img.decode();
      const c=document.createElement('canvas'); c.width=img.width; c.height=img.height; const x=c.getContext('2d'); x.drawImage(img,0,0);
      const d=x.getImageData(0,0,c.width,c.height); for(let i=0;i<d.data.length;i+=4){d.data[i]&=${mask}; d.data[i+1]&=${mask}; d.data[i+2]&=${mask};}
      x.putImageData(d,0,0); return c.toDataURL('image/png').split(',')[1];})()`);
    const reduced = recompressPng(Buffer.from(b64, 'base64'));
    if (reduced.length < png.length) png = reduced;
  }
  if (existing === 'jpg' || (existing !== 'png' && png.length > MAX)) {
    for (const q of [85, 75, 65, 55, 48, 42]) {
      const jpg = Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: q })).result.data, 'base64');
      png = jpg; file = `${name}.jpg`;
      if (jpg.length <= MAX) break;
    }
  }
  fs.writeFileSync(path.join(out, file), png);
  console.log(`${png.length <= MAX ? 'OK  ' : 'BIG '} ${file} ${png.length} bytes`);
  return png.length <= MAX;
}

await send('Page.enable'); await send('Runtime.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('vigil-theme', ${JSON.stringify(THEME)}); } catch (e) {}` });
const want = (...names) => !ONLY || names.some(n => ONLY.has(n));
let ok = true;
await goto('/');                                  ok &= await shoot('01-overview', 1280, 800);
await goto('/incidents/1');                       ok &= await shoot('02-investigation-detail', 1280, 900);
await goto('/graph?assoc=1'); await sleep(1500);  ok &= await shoot('03-graph-and-evidence-inspector', 1600, 800);
await goto('/campaigns/1');                       ok &= await shoot('04-campaign-playbook-alignment', 1280, 1000);
await goto('/scenarios'); await waitFor(`/Expected and actual/.test(document.body.innerText)`);
await ev(`(()=>{const i=document.querySelector('#rotation'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'1'); i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await sleep(1500);                                ok &= await shoot('05-scenario-lab-rotation-1', 1280, 1000);
await goto('/simulated-call');
await ev(`(()=>{const s=document.querySelector('select'); const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(s,'injection_attempt'); s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
await sleep(600);
for (let i = 0; i < 5; i++) { await click('button:has(svg.lucide-skip-forward)'); await sleep(1200); }
                                                  ok &= await shoot('06-simulated-call-injection', 1280, 1000);
await goto('/reports'); await waitFor(`/1. Observed facts/.test(document.body.innerText)`);
                                                  ok &= await shoot('07-report', 1280, 1000);
if (want('08-mobile-drawer')) {
  await goto('/incidents'); await click('button[aria-label="Open navigation menu"]'); await sleep(600);
                                                  ok &= await shoot('08-mobile-drawer', 390, 844, true);
}
if (want('10-script-dna-investigations')) {
  await goto('/incidents');                       ok &= await shoot('10-script-dna-investigations', 1280, 900);
}
if (want('11-script-dna-link-compare')) {
  await goto('/incidents/6?assoc=4'); await waitFor(`/Script DNA, side by side/.test(document.body.innerText) && !/Loading both scripts/.test(document.body.innerText)`);
  await sleep(600);                               ok &= await shoot('11-script-dna-link-compare', 1280, 900);
}
if (want('09-graph-mobile')) {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await goto('/graph'); await sleep(1500);         ok &= await shoot('09-graph-mobile', 390, 844, true);
}

await send('Browser.close').catch(() => {});
ws.close();
setTimeout(() => process.exit(ok ? 0 : 1), 300);
