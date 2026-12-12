import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9361;
const htmlPath = path.resolve(path.join(HERE, 'modul-backend.html'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--no-first-run','--allow-file-access-from-files',`--remote-debugging-port=${PORT}`,`--user-data-dir=${path.join(process.env.TEMP,'humass-final-profile')}`,'about:blank'], { stdio: 'ignore' });
let targets;
for (let i=0;i<80;i++){ try{ targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if(targets.length) break; }catch{} await sleep(250); }
const ws = new WebSocket((targets.find(t=>t.type==='page')||targets[0]).webSocketDebuggerUrl);
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
let id=0; const pending=new Map();
ws.onmessage=(ev)=>{const m=JSON.parse(ev.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const mid=++id;pending.set(mid,{resolve,reject});ws.send(JSON.stringify({id:mid,method,params}));});
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate',{url:'file:///'+htmlPath.replace(/\\/g,'/')});
for(let i=0;i<480;i++){const r=await send('Runtime.evaluate',{expression:'!!window.__PDF_READY__',returnByValue:true}); if(r.result.value) break; await sleep(250);}
const r = await send('Runtime.evaluate',{expression:`JSON.stringify((function(){
  var out = {};
  out.parts = document.querySelectorAll('.part-title').length;
  out.chapters = document.querySelectorAll('.chapter-title').length;
  out.sections = document.querySelectorAll('h2.section-title').length;

  var ids = {}, dup = [];
  document.querySelectorAll('[id]').forEach(function(el){
    if (ids[el.id]) dup.push(el.id); else ids[el.id] = 1;
  });
  out.duplicateIds = dup;

  var toc = Array.from(document.querySelectorAll('ol.toc a'));
  var mismatch = [], missingTarget = [];
  toc.forEach(function(a, i){
    var href = a.getAttribute('href') || '';
    var t = href.charAt(0) === '#' ? document.getElementById(href.slice(1)) : null;
    var pg = t && t.closest('.pagedjs_page');
    var expected = pg && pg.getAttribute('data-page-number');
    var slot = a.querySelector('.pg');
    var got = slot ? slot.textContent.trim() : '';
    if (!t) missingTarget.push({ href: href, text: a.innerText.slice(0, 40) });
    else if (expected !== got) mismatch.push({ i: i, href: href, expected: expected, got: got });
  });
  out.tocLinks = toc.length;
  out.missingTarget = missingTarget.slice(0, 5);
  out.tocMismatch = mismatch.slice(0, 5);
  out.tocMismatchCount = mismatch.length;

  // Pastikan tiap heading hanya berada pada satu halaman.
  var spread = [];
  document.querySelectorAll('.chapter-title, .part-title').forEach(function(h){
    var n = h.closest('.pagedjs_page');
    if (!n) spread.push(h.id || h.textContent.slice(0, 30));
  });
  out.headingOutsidePage = spread;

  // Ukuran fisik halaman pertama dan isi halaman.
  var p1 = document.querySelector('.pagedjs_page');
  out.pageRect = p1 ? { w: Math.round(p1.getBoundingClientRect().width), h: Math.round(p1.getBoundingClientRect().height) } : null;
  return out;
})())`,returnByValue:true});
console.log(JSON.stringify(JSON.parse(r.result.value),null,2));
ws.close(); chrome.kill(); process.exit(0);
