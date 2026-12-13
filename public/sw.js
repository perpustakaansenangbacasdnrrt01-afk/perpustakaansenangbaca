const CACHE='senang-baca-v183';
const APP_ASSETS=['./','./index.html','./manifest.webmanifest','./logo_perpustakaan.jpg','./logo_perpustakaan_dashboard.png','./katalog_full.tsv','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./favicon-48.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>Promise.all(APP_ASSETS.map(a=>c.add(a).catch(()=>{})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('senang-baca-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const url=new URL(e.request.url);
  if(url.pathname.includes('/api/')||url.pathname.startsWith('/__')||url.pathname==='/logout') return;
  const isAppShell=url.pathname.endsWith('/index.html')||url.pathname.endsWith('/sw.js')||url.pathname.endsWith('/')||url.pathname.endsWith('/manifest.webmanifest');
  if(isAppShell){e.respondWith(fetch(e.request,{cache:'no-store'}).then(res=>{if(res.ok&&!(res.headers.get('Content-Type')||'').includes('text/html')||res.ok&&res.headers.get('Cache-Control')!=='no-store'){const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return res}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));return;}
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return res}).catch(()=>caches.match('./index.html'))));
});
