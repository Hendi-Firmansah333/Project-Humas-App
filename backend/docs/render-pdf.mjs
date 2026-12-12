/**
 * Render modul-backend.html menjadi PDF A4 memakai Chrome headless + CDP.
 *
 * Pemakaian:
 *   node render-pdf.mjs [html] [pdf] [shotsDir] [jumlahScreenshot]
 *
 * Default:
 *   html  = ./modul-backend.html
 *   pdf   = ../../Modul_Pembelajaran_Backend_HUMASS.pdf
 *   shots = (kosong = tidak mengambil screenshot)
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const CHROME = CANDIDATES.find((p) => existsSync(p));
if (!CHROME) {
  console.error('Chrome tidak ditemukan. Set CHROME_PATH.');
  process.exit(1);
}

const PORT = Number(process.env.PDF_PORT || 9341);
const PROFILE = path.join(process.env.TEMP || process.env.TMPDIR || '.', `humass-pdf-profile-${PORT}`);

const args = process.argv.slice(2);
const htmlPath = path.resolve(args[0] || path.join(HERE, 'modul-backend.html'));
const pdfPath = path.resolve(args[1] || path.join(HERE, '..', '..', 'Modul_Pembelajaran_Backend_HUMASS.pdf'));
const shotsDir = args[2] ? path.resolve(args[2]) : null;
const shotLimit = Number(args[3] || 8);

if (!existsSync(htmlPath)) {
  console.error('HTML tidak ditemukan:', htmlPath);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME_ARGS = [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--hide-scrollbars',
  '--allow-file-access-from-files',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  'about:blank',
];

async function main() {
  mkdirSync(path.dirname(pdfPath), { recursive: true });
  const chrome = spawn(CHROME, CHROME_ARGS, { stdio: 'ignore' });

  let targets;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      targets = await r.json();
      if (targets.length) break;
    } catch {}
    await sleep(250);
  }
  if (!targets) throw new Error('Chrome DevTools tidak tersedia');
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');

  const url = 'file:///' + htmlPath.replace(/\\/g, '/');
  await send('Page.navigate', { url });

  const started = Date.now();
  let state = {};
  for (let i = 0; i < 480; i++) {
    const r = await send('Runtime.evaluate', {
      expression:
        'JSON.stringify({ ready: !!window.__PDF_READY__, pages: document.querySelectorAll(".pagedjs_page").length, fonts: document.fonts.status })',
      returnByValue: true,
    });
    state = JSON.parse(r.result.value || '{}');
    if (state.ready && state.pages > 0) break;
    if (i % 20 === 0) console.log('menunggu render...', state.pages || 0, 'halaman');
    await sleep(250);
  }
  if (!state.ready || !state.pages) {
    throw new Error(`Render tidak selesai. Status terakhir: ${JSON.stringify(state)}`);
  }
  console.log(`Render siap: ${state.pages} halaman dalam ${Math.round((Date.now() - started) / 1000)}s`);

  await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
  await sleep(400);

  // Cek overflow horizontal pada tiap halaman.
  const overflow = await send('Runtime.evaluate', {
    expression: `JSON.stringify((function(){
      var out = [];
      document.querySelectorAll('.pagedjs_page').forEach(function(p, i){
        if (p.scrollWidth > p.clientWidth + 2) out.push({ page: i + 1, scroll: p.scrollWidth, client: p.clientWidth });
      });
      return out;
    })())`,
    returnByValue: true,
  });
  const bad = JSON.parse(overflow.result.value || '[]');
  if (bad.length) console.warn('Halaman dengan overflow horizontal:', bad);
  else console.log('Tidak ada overflow horizontal.');

  const pdfParams = {
    printBackground: true,
    preferCSSPageSize: true,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
    displayHeaderFooter: false,
  };

  // Outline dokumen dari heading (didukung Chrome baru). Diabaikan bila gagal.
  try {
    pdfParams.generateDocumentOutline = true;
  } catch {}

  let pdf;
  try {
    pdf = await send('Page.printToPDF', pdfParams);
  } catch (e) {
    console.warn('printToPDF dengan outline gagal, ulangi tanpa outline:', e.message);
    delete pdfParams.generateDocumentOutline;
    pdf = await send('Page.printToPDF', pdfParams);
  }

  writeFileSync(pdfPath, Buffer.from(pdf.data, 'base64'));
  console.log('PDF ditulis:', pdfPath);

  if (shotsDir) {
    mkdirSync(shotsDir, { recursive: true });
    await send('Emulation.setDeviceMetricsOverride', {
      width: 794,
      height: 1123,
      deviceScaleFactor: 1.2,
      mobile: false,
    });
    const count = state.pages;
    const limit = Math.min(count, shotLimit);
    for (let i = 0; i < limit; i++) {
      await send('Runtime.evaluate', {
        expression: `document.querySelectorAll('.pagedjs_page')[${i}].scrollIntoView({block:'start'})`,
      });
      await sleep(180);
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(path.join(shotsDir, `page-${String(i + 1).padStart(2, '0')}.png`), Buffer.from(shot.data, 'base64'));
    }
    console.log('Screenshot:', limit, 'dari', count, 'halaman');
  }

  ws.close();
  chrome.kill();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
