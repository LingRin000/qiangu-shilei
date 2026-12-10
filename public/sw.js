'use strict';
const ROOT=new URL(self.registration.scope);
const PREFIX='qijue-platform-shell:'+ROOT.pathname+':';
const SHELL=PREFIX+'__BUILD__';
const BOOK='qijue-books:'+ROOT.pathname;
const canon=p=>new URL(p,ROOT).href;
const files=__SHELL_FILES__;
const entry=canon('./index.html');
const urls=new Set(files.map(canon));
self.addEventListener('install',e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll([...urls].map(u=>new Request(u,{cache:'reload'}))))));
self.addEventListener('message',e=>{if(e.data==='ACTIVATE_APP_UPDATE')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith(PREFIX)&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  if(u.origin!==ROOT.origin||!u.pathname.startsWith(ROOT.pathname))return;
  // Serve the active build atomically; new builds only take over when old pages close or user applies.
  if(e.request.mode==='navigate'&&(u.pathname===ROOT.pathname||u.pathname===new URL(entry).pathname)){
    e.respondWith(caches.open(SHELL).then(c=>c.match(entry)).then(r=>r||fetch(e.request)));return;
  }
  if(urls.has(u.href)){e.respondWith(caches.open(SHELL).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));return;}
  if(u.pathname.startsWith(new URL('./data/',ROOT).pathname)&&u.searchParams.has('v')){
    e.respondWith(caches.open(BOOK).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));
  }
});
