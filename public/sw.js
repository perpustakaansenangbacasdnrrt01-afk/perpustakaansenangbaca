// v215: cek server lebih jarang; cadangan server dipadatkan; cache dinaikkan.
// v214: hemat baca/tulis D1 (sinkronisasi); cache dinaikkan.
// v213: label buku, katalog per judul, dan kartu peminjaman bisa dipilih lewat judul buku; cache dinaikkan.
// v212: unduhan kartu anggota bisa memilih lewat nama atau nomor; cache dinaikkan.
// v211: Kelola Data: kolom Kartu Anggota (tombol per baris) dihapus; unduhan PDF F4 kartu anggota tetap ada; cache dinaikkan.
// v210: menu Katalog Buku: kolom Download Katalog/Kartu Peminjaman/Label Buku per baris dihapus, tabel dirapikan, import & template Excel diperbaiki; cache dinaikkan.
// v209: unduhan PDF F4 (kartu anggota, label buku, katalog per judul, kartu peminjaman) bisa memilih nomor tertentu secara acak; cache dinaikkan.
// v208: akun petugas: menu Laporan tidak tampil (admin tetap lengkap); cache dinaikkan.
// v207: Kelola Data: murid dan barang baru ditambahkan di bagian paling bawah daftar (sebelumnya di paling atas); cache dinaikkan.
// v206: akun petugas: menu Statistik diganti menu Riwayat (daftar kunjungan hanya-lihat); cache dinaikkan.
// v205: level petugas juga tanpa menu Backup Data; pemisah menu dirapikan; cache dinaikkan.
// v204: login dua level (admin = semua menu; petugas = tanpa Data Kunjungan & Kelola Data), urutan menu dirapikan; cache dinaikkan.
// v199: file unduhan (PDF/Excel/ZIP/CSV/JSON, lampiran, atau berukuran besar) tidak pernah disimpan ke cache penyimpanan perangkat.
// v198: status Guru -> kolom Kelas aktif, murid bisa dipilih sesuai kelas; cache dinaikkan agar versi baru terpakai.
// v196: form Daftar Kunjungan diperbarui (cari murid hanya untuk status Murid; tambah nama pengunjung non-murid).
// v195: cache dinaikkan agar template kartu murid baru (label "Sekolah") terpakai di semua perangkat.
// v194: aplikasi dibuka dari ikon (PWA) tidak lagi "This site can't be reached / ERR_FAILED".
// Penyebab umum: halaman yang tersimpan di cache berasal dari pengalihan (redirect, mis. /index.html -> /) lalu dipakai untuk
// membuka halaman -> browser menolaknya. Sekarang semua halaman utama disimpan & disajikan tanpa status "redirected",
// dan halaman login tidak pernah ikut tersimpan di cache.
const CACHE='senang-baca-v215';
const ROOT=new URL('./',self.registration.scope).href;
const APP_ASSETS=['./','./manifest.webmanifest','./logo_perpustakaan.jpg','./logo_perpustakaan_dashboard.png','./katalog_full.tsv','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./favicon-48.png','./kartu_template_anggota.png','./kartu_template_murid.png'];
// v199: respons yang merupakan file unduhan atau terlalu besar tidak ikut disimpan di cache (hemat penyimpanan).
const NO_CACHE_EXT=/\.(pdf|xlsx|xls|zip|csv|json|docx)$/i;
const NO_CACHE_TYPE=/pdf|spreadsheet|ms-excel|octet-stream|zip|csv|json|msword|officedocument/i;
function skipCache(url,res){
  if(NO_CACHE_EXT.test(url.pathname))return true;
  const h=res&&res.headers; if(!h)return false;
  if(/attachment/i.test(h.get('Content-Disposition')||''))return true;
  if(NO_CACHE_TYPE.test(h.get('Content-Type')||''))return true;
  if(Number(h.get('Content-Length')||0)>3*1024*1024)return true;
  return false;
}
const noStore=res=>/no-store/i.test((res&&res.headers&&res.headers.get('Cache-Control'))||'');
function clean(res){   // buang tanda "redirected" agar boleh dipakai untuk membuka halaman
  if(res&&res.redirected)return new Response(res.body,{status:res.status,statusText:res.statusText,headers:res.headers});
  return res;
}
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>Promise.all(APP_ASSETS.map(a=>
  fetch(a,{cache:'no-cache',credentials:'same-origin',redirect:'follow',headers:a==='./'?{'Accept':'text/html'}:undefined}).then(r=>(r.ok&&!noStore(r))?c.put(a,clean(r)):null).catch(()=>{})
))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('senang-baca-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.pathname.includes('/api/')||url.pathname.startsWith('/__')||url.pathname==='/logout')return;
  const isDoc=url.pathname.endsWith('/')||url.pathname.endsWith('/index.html');
  const isAppShell=isDoc||url.pathname.endsWith('/sw.js')||url.pathname.endsWith('/manifest.webmanifest');
  if(isAppShell){
    // Halaman utama (/ dan /index.html) memakai satu salinan yang sama (ROOT). Cepat: validasi ke server (ETag);
    // bila server lambat >1,5 detik dan ada salinan tersimpan, langsung pakai salinan.
    const key=isDoc?ROOT:e.request;
    const net=fetch(isDoc?url.href:e.request,{cache:'no-cache',credentials:'same-origin',redirect:'follow',headers:isDoc?{'Accept':'text/html,application/xhtml+xml'}:undefined}).then(res=>{
      const out=clean(res);
      if(res.ok&&!noStore(res)){const copy=out.clone();caches.open(CACHE).then(c=>c.put(key,copy))}
      return out;
    });
    e.waitUntil(net.catch(()=>{}));
    e.respondWith(caches.match(key).then(cached=>{
      if(!cached)return net.catch(()=>caches.match(ROOT).then(r=>r?clean(r):Response.error()));
      return Promise.race([net.catch(()=>clean(cached)),new Promise(r=>setTimeout(()=>r(clean(cached)),1500))]);
    }));
    return;
  }
  e.respondWith(caches.match(e.request).then(r=>r?clean(r):fetch(e.request).then(res=>{if(res.ok&&res.status===200&&!skipCache(url,res)){const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return clean(res)}).catch(()=>caches.match(ROOT).then(x=>x?clean(x):Response.error()))));
});
