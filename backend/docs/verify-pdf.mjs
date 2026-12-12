import { spawn } from 'node:child_process';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9357;
const htmlPath = path.resolve(process.argv[2] || path.join(HERE, 'modul-backend.html'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--no-first-run','--allow-file-access-from-files',`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(process.env.TEMP,'humass-verify-final')}`,'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 80; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {} await sleep(250); }
const ws = new WebSocket((targets.find(t => t.type === 'page') || targets[0]).webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });

await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: 'file:///' + htmlPath.replace(/\\/g, '/') });
let state = {};
for (let i = 0; i < 480; i++) {
  const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({ready:!!window.__PDF_READY__,pages:document.querySelectorAll(".pagedjs_page").length})', returnByValue: true });
  state = JSON.parse(r.result.value || '{}');
  if (state.ready && state.pages) break;
  await sleep(250);
}
if (!state.ready) throw new Error('render belum siap: ' + JSON.stringify(state));
await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
await sleep(300);

const r = await send('Runtime.evaluate', {
  expression: `JSON.stringify((function(){
    var pages = Array.from(document.querySelectorAll('.pagedjs_page'));
    var empty = [], overV = [], overH = [];
    pages.forEach(function(p, i){
      var c = p.querySelector('.pagedjs_page_content');
      var t = (p.innerText || '').replace(/\\s+/g,' ').trim();
      if (!c || t.length < 25) empty.push({ n: i+1, len: t.length, sample: t.slice(0,40) });
      if (c && c.scrollHeight > c.clientHeight + 3) overV.push({ n: i+1, sh: c.scrollHeight, ch: c.clientHeight });
      if (p.scrollWidth > p.clientWidth + 2) overH.push({ n: i+1, sw: p.scrollWidth, cw: p.clientWidth });
    });

    var toc = Array.from(document.querySelectorAll('ol.toc a'));
    var tocNums = toc.map(function(a){ var s=a.querySelector('.pg'); return s ? s.textContent.trim() : ''; });
    var tocMissing = tocNums.filter(function(v){ return !/^\\d+$/.test(v); }).length;
    var tocBadOrder = [];
    var prev = 0;
    toc.forEach(function(a, i){
      var n = parseInt(tocNums[i], 10);
      if (n && n < prev) tocBadOrder.push({ i: i, text: a.innerText.replace(/\\s+/g,' ').trim().slice(0,50), n: n, prev: prev });
      if (n) prev = n;
    });

    var footers = [];
    pages.forEach(function(p, i){
      var br = p.querySelector('.pagedjs_margin-bottom-right .pagedjs_margin-content');
      var bl = p.querySelector('.pagedjs_margin-bottom-left .pagedjs_margin-content');
      var rBr = br && br.getBoundingClientRect();
      if (i < 10 || i > pages.length - 4) footers.push({
        n: i + 1,
        right: br ? getComputedStyle(br, '::after').content : null,
        blTxt: bl ? bl.textContent.trim() : '',
        w: rBr ? Math.round(rBr.width) : 0
      });
    });

    var kickers = [];
    Array.from(document.querySelectorAll('.chapter-kicker')).forEach(function(k, i){
      if (i < 9) kickers.push({ i: i + 1, text: k.textContent.trim(), id: k.closest('.chapter').querySelector('.chapter-title').id });
    });

    var tocSamples = [];
    toc.forEach(function(a, i){
      if (i >= 28 && i <= 40) tocSamples.push(a.innerText.replace(/\\s+/g, ' ').trim());
    });

    var codeBlocks = Array.from(document.querySelectorAll('pre'));
    var codeOverflow = codeBlocks.filter(function(pre){ return pre.scrollWidth > pre.clientWidth + 3; }).length;

    return {
      pages: pages.length,
      empty: empty,
      overV: overV.slice(0, 10),
      overH: overH.slice(0, 5),
      tocCount: toc.length,
      tocMissing: tocMissing,
      tocBadOrder: tocBadOrder.slice(0, 5),
      tocFirst: tocNums.slice(0, 8),
      tocLast: tocNums.slice(-6),
      tocSamples: tocSamples,
      kickers: kickers,
      footers: footers,
      codeBlocks: codeBlocks.length,
      codeOverflow: codeOverflow
    };
  })())`, returnByValue: true,
});
console.log(JSON.stringify(JSON.parse(r.result.value), null, 2));
ws.close(); chrome.kill(); process.exit(0);
