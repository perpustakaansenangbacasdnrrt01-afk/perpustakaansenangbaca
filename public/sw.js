const CACHE='senang-baca-v194';
const APP_ASSETS=['./','./index.html','./manifest.webmanifest','./logo_perpustakaan.jpg','./logo_perpustakaan_dashboard.png','./katalog_full.tsv','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./favicon-48.png','./kartu_template_anggota.png','./kartu_template_murid.png'];
// v194: respons hasil redirect (mis. /index.html -> /) TIDAK boleh dipakai untuk menjawab navigasi (ERR_FAILED saat ikon PWA dibuka).
// Salinan disimpan/disajikan sebagai respons biasa (redirected=false).
async function clean(res){
  if(!res||!res.redirected)return res;
  const b=await res.blob();
  return new Response(b,{status:res.status,statusText:res.statusText,headers:res.headers});
}
async function addClean(c,a){
  const r=await fetch(a);
  if(r&&r.ok)await c.put(a,await clean(r));
}
// Pustaka pihak ketiga (dimuat dengan crossorigin) ikut disimpan agar aplikasi cepat terbuka dan tetap jalan saat sinyal lemah.
const CDN_ASSETS=['https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js','https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js','https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js','https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>Promise.all([...APP_ASSETS.map(a=>addClean(c,a).catch(()=>{})),...CDN_ASSETS.map(a=>c.add(new Request(a,{mode:'cors'})).catch(()=>{}))])).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('senang-baca-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const url=new URL(e.request.url);
  if(url.pathname.includes('/api/')||url.pathname.startsWith('/__')||url.pathname==='/logout') return;
  const isAppShell=url.pathname.endsWith('/index.html')||url.pathname.endsWith('/sw.js')||url.pathname.endsWith('/')||url.pathname.endsWith('/manifest.webmanifest');
  if(isAppShell){
    // v192: langsung buka dari salinan tersimpan (tanpa menunggu server), lalu perbarui salinan di latar belakang.
    // Versi baru otomatis dipakai pada pembukaan berikutnya; halaman diberi tahu lewat pesan 'sb-update'.
    const req=e.request;
    const refresh=(async()=>{
      try{
        const res=await fetch(req,{cache:'no-cache'});
        if(!res.ok||res.headers.get('X-SB-Page')==='login')return res;   // halaman login dari server tidak disimpan
        const c=await caches.open(CACHE);
        const old=await c.match(req);
        await c.put(req,await clean(res.clone()));
        if(old){const a=old.headers.get('ETag'),b=res.headers.get('ETag');if(a&&b&&a!==b){(await self.clients.matchAll()).forEach(x=>x.postMessage({type:'sb-update'}))}}
        return res;
      }catch(err){return null}
    })();
    e.waitUntil(refresh);
    e.respondWith(caches.match(req).then(cached=>cached||refresh.then(r=>r||caches.match('./index.html')).then(r=>r||Response.error())).then(clean));
    return;
  }
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(async res=>{if(res.ok){const copy=await clean(res.clone());caches.open(CACHE).then(c=>c.put(e.request,copy))}return res}).catch(()=>caches.match('./index.html'))).then(clean));
});
