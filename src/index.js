// Perpustakaan Senang Baca SDN Rorotan 01 - Cloudflare Worker + Static Assets (folder public/)
// Menyediakan login, /api/state, /api/rescue, /api/history, /api/health dan menyimpan data PERMANEN di Cloudflare D1.
// Binding (diatur di wrangler.jsonc):  DB = database D1,  ASSETS = file statis di folder public/.
// Login: username senangbaca. Kata sandi admin = semua menu; kata sandi 20100677 = petugas (tanpa Data Kunjungan & Kelola Data).
// Opsional ganti lewat variabel APP_USERNAME, APP_PASSWORD (petugas) dan APP_ADMIN_PASSWORD (admin).
//
// Cara simpan: seluruh data (JSON) dipotong menjadi beberapa baris "chunk" (batas baris D1 = 2 MB) dan ditulis sebagai
// satu "generasi" baru. Penunjuk generasi aktif (pb_meta) diganti secara atomik dengan pengecekan revisi (anti tabrakan).
// Generasi lama tetap disimpan sebagai riwayat cadangan: 10 terbaru + yang terbaru tiap hari selama 30 hari.

const CHUNK = 600000;                 // karakter per baris
const MAX_BODY = 15 * 1024 * 1024;    // batas data (15 MB) agar jumlah query per permintaan tetap aman
// v200: hemat penyimpanan D1. Data aktif tetap utuh & permanen; yang dikurangi hanya jumlah salinan riwayat cadangan.
const KEEP_RECENT = 3, KEEP_DAYS = 7, KEEP_RESCUE = 2;
// v215: cadangan riwayat maks. tiap 30 menit (segera bila data menyusut tajam) dan dipadatkan (gzip).
const BACKUP_INTERVAL_MS = 30 * 60 * 1000, GZ = 'gz1:';

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return GZ + btoa(bin);
}
async function gunzip(data) {
  const bytes = Uint8Array.from(atob(data.slice(GZ.length)), c => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
// Memadatkan satu cadangan dalam satu transaksi; bila gagal, cadangan asli tetap utuh.
async function compressGen(db, gen) {
  const r = await db.prepare("SELECT v FROM pb_chunks WHERE gen = ?1 ORDER BY i").bind(gen).all();
  const text = (r.results || []).map(x => x.v).join('');
  if (!text || text.startsWith(GZ)) return;
  const parts = splitChunks(await gzip(text));
  const still = "EXISTS (SELECT 1 FROM pb_meta WHERE instr(history, ?2) > 0)";
  await db.batch([
    db.prepare("DELETE FROM pb_chunks WHERE gen = ?1 AND " + still).bind(gen, gen),
    ...parts.map((c, i) => db.prepare("INSERT INTO pb_chunks (gen, i, v) SELECT ?1, ?3, ?4 WHERE " + still).bind(gen, gen, i, c))
  ]);
}

const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }
});
const jsonText = text => new Response(text, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const EMPTY_STATE = () => ({ version: 3, revision: 0, updatedAt: null, visits: [], master: null });
const isValidState = s => !!s && typeof s === 'object' && Array.isArray(s.visits);
function stateWeight(s) {
  if (!isValidState(s)) return 0;
  let w = s.visits.length; const m = s.master;
  if (m && typeof m === 'object') {
    if (Array.isArray(m.books)) w += m.books.length;
    if (Array.isArray(m.items)) w += m.items.length;
    if (m.students && typeof m.students === 'object') for (const k of Object.keys(m.students)) if (Array.isArray(m.students[k])) w += m.students[k].length;
  }
  return w;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let schemaReady = null;
function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS pb_meta (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL DEFAULT 0, gen TEXT NOT NULL DEFAULT '', chunks INTEGER NOT NULL DEFAULT 0, weight INTEGER NOT NULL DEFAULT 0, updated_at TEXT, history TEXT NOT NULL DEFAULT '[]')"),
      db.prepare("CREATE TABLE IF NOT EXISTS pb_chunks (gen TEXT NOT NULL, i INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (gen, i))"),
      db.prepare("CREATE TABLE IF NOT EXISTS pb_rescue (gen TEXT PRIMARY KEY, at TEXT NOT NULL, chunks INTEGER NOT NULL)"),
      db.prepare("INSERT OR IGNORE INTO pb_meta (id) VALUES (1)")
    ]).catch(e => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// v214: tabel hanya dibuat bila memang belum ada (tidak lagi dicek ulang setiap kali Worker baru menyala).
const metaQuery = db => db.prepare("SELECT revision, gen, chunks, weight, updated_at, history FROM pb_meta WHERE id = 1").first();
async function readMeta(db) {
  try { const m = await metaQuery(db); if (m) return m; }
  catch (e) { if (!/no such table/i.test(String(e && e.message || e))) throw e; }
  schemaReady = null; await ensureSchema(db);
  return metaQuery(db);
}
// v214: isi satu generasi tidak pernah berubah, jadi boleh disimpan sementara di memori Worker (hemat baca D1).
let genCache = { gen: '', text: '' };

async function readGen(db, gen, expectChunks) {
  const r = await db.prepare("SELECT v FROM pb_chunks WHERE gen = ?1 ORDER BY i").bind(gen).all();
  const rows = r.results || [];
  if (!rows.length) return null;
  const packed = rows[0].v.startsWith(GZ);   // cadangan padat: jumlah potongannya berbeda dari catatan riwayat
  if (!packed && expectChunks && rows.length !== expectChunks) return null;
  try { let text = rows.map(x => x.v).join(''); if (packed) text = await gunzip(text); const s = JSON.parse(text); return isValidState(s) ? s : null; } catch (e) { return null; }
}
function parseHistory(meta) { try { const h = JSON.parse(meta.history || '[]'); return Array.isArray(h) ? h : []; } catch (e) { return []; } }

// Baca data aktif; bila generasi aktif rusak/tidak lengkap, otomatis pakai riwayat terbaru yang utuh.
async function loadCurrent(db, meta) {
  if (!meta || !meta.gen) return { state: EMPTY_STATE(), fromBackup: false };
  const s = await readGen(db, meta.gen, meta.chunks);
  if (s) return { state: s, fromBackup: false };
  const hist = parseHistory(meta).slice().reverse();
  for (const h of hist) { const b = await readGen(db, h.gen, h.chunks); if (b) return { state: b, fromBackup: true }; }
  return { state: null, fromBackup: false, error: true };
}

// v200: sidik jari isi data (tanpa nomor revisi/waktu) agar penyimpanan yang isinya sama persis tidak membuat salinan baru di D1.
async function contentHash(state) {
  const c = { ...state }; delete c.baseRevision; delete c.revision; delete c.updatedAt; delete c.version;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(c))));
  return Array.from(d).map(x => x.toString(16).padStart(2, '0')).join('');
}

function splitChunks(text) { const out = []; for (let i = 0; i < text.length; i += CHUNK) out.push(text.slice(i, i + CHUNK)); return out.length ? out : ['']; }

function pruneHistory(hist, now) {
  const sorted = hist.slice().sort((a, b) => a.at < b.at ? -1 : 1);
  const keep = new Set(sorted.slice(-KEEP_RECENT).map(h => h.gen));
  const perDay = new Map();
  for (const h of sorted) { if (now - Date.parse(h.at) > KEEP_DAYS * 86400000) continue; perDay.set(h.at.slice(0, 10), h.gen); }
  for (const g of perDay.values()) keep.add(g);
  if (sorted.length) keep.add(sorted[sorted.length - 1].gen);
  return { kept: sorted.filter(h => keep.has(h.gen)), dropped: sorted.filter(h => !keep.has(h.gen)) };
}

async function handleStateGet(db, url) {
  const meta = await readMeta(db);
  const want = url.searchParams.get('rev');
  if (want !== null) {   // ambil revisi lama dari riwayat (untuk pemulihan manual)
    const h = parseHistory(meta).find(x => String(x.rev) === want);
    if (!h) return json({ ok: false, error: 'Revisi tidak ditemukan pada riwayat.' }, 404);
    const s = await readGen(db, h.gen, h.chunks);
    return s ? json(s) : json({ ok: false, error: 'Revisi rusak.' }, 500);
  }
  if (meta.gen && genCache.gen === meta.gen) return jsonText(genCache.text);
  const cur = await loadCurrent(db, meta);
  if (cur.error) return json({ ok: false, error: 'Data di server tidak dapat dibaca. Coba lagi.' }, 503);
  const text = JSON.stringify(cur.state);
  if (meta.gen && !cur.fromBackup) genCache = { gen: meta.gen, text };
  return jsonText(text);
}

async function handleStatePut(db, request, ctx) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return json({ ok: false, error: 'Data terlalu besar untuk disimpan.' }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'Data terlalu besar untuk disimpan.' }, 413);
  let state;
  try { state = JSON.parse(raw); if (!isValidState(state)) throw new Error('Format data tidak valid'); }
  catch (e) { return json({ ok: false, error: e.message || 'Format data tidak valid' }, 400); }

  const meta = await readMeta(db);
  const curRev = Number(meta.revision || 0);
  // v200/v214: bila isi data sama persis dengan data aktif di server, tidak perlu menulis apa pun, juga bila nomor revisi
  // pengirim sudah lama (dicek sebelum cek bentrok agar tidak memicu salinan darurat dan penyimpanan ulang).
  const hash = await contentHash(state);
  const curEntry = parseHistory(meta).find(h => h.gen === meta.gen);
  if (curEntry && curEntry.hash && curEntry.hash === hash)
    return json({ ok: true, revision: curRev, updatedAt: meta.updated_at, unchanged: true });

  const hasBase = state.baseRevision !== undefined && state.baseRevision !== null;
  if (hasBase && Number(state.baseRevision || 0) !== curRev) {
    const cur = await loadCurrent(db, meta);
    if (cur.error) return json({ ok: false, error: 'Data di server sementara tidak dapat dibaca. Coba lagi.' }, 503);
    return json({ ok: false, error: 'Data server sudah berubah.', revision: curRev, state: cur.state }, 409);
  }
  if (stateWeight(state) === 0 && Number(meta.weight || 0) > 0 && request.headers.get('x-allow-empty') !== '1')
    return json({ ok: false, error: 'Penyimpanan ditolak: data kosong tidak boleh menimpa data yang sudah ada.' }, 422);

  const now = new Date();
  state.version = 3; state.revision = curRev + 1; state.updatedAt = now.toISOString(); delete state.baseRevision;
  const text = JSON.stringify(state);
  const chunks = splitChunks(text);
  const gen = 'g' + state.revision + '-' + newId();
  const weight = stateWeight(state);

  // 1) tulis generasi baru (belum aktif)
  await db.batch(chunks.map((c, i) => db.prepare("INSERT INTO pb_chunks (gen, i, v) VALUES (?1, ?2, ?3)").bind(gen, i, c)));

  // 2) aktifkan secara atomik hanya jika revisi belum berubah (anti tabrakan antar perangkat)
  let hist = parseHistory(meta);
  // v215: versi sebelumnya disimpan sebagai cadangan hanya bila sudah waktunya; selain itu langsung dihapus.
  const prev = hist.find(h => h.gen === meta.gen);
  let backup = null, skipped = null;
  if (prev) {
    const lastKept = Math.max(0, ...hist.filter(h => h !== prev).map(h => h.kept || Date.parse(h.at) || 0));
    if (now.getTime() - lastKept >= BACKUP_INTERVAL_MS || weight < prev.weight * 0.7) { backup = prev; prev.kept = now.getTime(); }
    else { skipped = prev; hist = hist.filter(h => h !== prev); }
  }
  hist.push({ gen, rev: state.revision, at: state.updatedAt, chunks: chunks.length, weight, hash });
  const { kept, dropped } = pruneHistory(hist, now.getTime());
  if (skipped) dropped.push(skipped);
  const cas = await db.prepare("UPDATE pb_meta SET revision = ?1, gen = ?2, chunks = ?3, weight = ?4, updated_at = ?5, history = ?6 WHERE id = 1 AND revision = ?7")
    .bind(state.revision, gen, chunks.length, weight, state.updatedAt, JSON.stringify(kept), curRev).run();
  const changed = cas && cas.meta ? cas.meta.changes : 0;
  if (!changed) {
    await db.prepare("DELETE FROM pb_chunks WHERE gen = ?1").bind(gen).run();
    const m2 = await readMeta(db); const cur = await loadCurrent(db, m2);
    if (cur.error) return json({ ok: false, error: 'Data di server sementara tidak dapat dibaca. Coba lagi.' }, 503);
    return json({ ok: false, error: 'Data server sudah berubah.', revision: Number(m2.revision || 0), state: cur.state }, 409);
  }
  // 3) bersihkan generasi yang sudah keluar dari riwayat
  if (dropped.length) { try { await db.batch(dropped.map(h => db.prepare("DELETE FROM pb_chunks WHERE gen = ?1").bind(h.gen))); } catch (e) { /* dibersihkan pada penyimpanan berikutnya */ } }
  genCache = { gen, text };
  if (backup && kept.includes(backup)) {
    const job = compressGen(db, backup.gen).catch(() => {});
    if (ctx) ctx.waitUntil(job); else await job;
  }
  return json({ ok: true, revision: state.revision, updatedAt: state.updatedAt });
}

async function handleRescue(db, request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'Data terlalu besar.' }, 413);
  let st;
  try { st = JSON.parse(raw || '{}'); if (!isValidState(st)) throw new Error('Format data tidak valid'); } catch (e) { return json({ ok: false, error: e.message }, 400); }
  await ensureSchema(db);
  const gen = 'r-' + Date.now().toString(36) + '-' + newId();
  const chunks = splitChunks(JSON.stringify(st));
  await db.batch([
    ...chunks.map((c, i) => db.prepare("INSERT INTO pb_chunks (gen, i, v) VALUES (?1, ?2, ?3)").bind(gen, i, c)),
    db.prepare("INSERT INTO pb_rescue (gen, at, chunks) VALUES (?1, ?2, ?3)").bind(gen, new Date().toISOString(), chunks.length)
  ]);
  const old = await db.prepare("SELECT gen FROM pb_rescue ORDER BY at DESC LIMIT -1 OFFSET ?1").bind(KEEP_RESCUE).all();
  const drop = (old.results || []).map(r => r.gen);
  if (drop.length) await db.batch(drop.flatMap(g => [db.prepare("DELETE FROM pb_chunks WHERE gen = ?1").bind(g), db.prepare("DELETE FROM pb_rescue WHERE gen = ?1").bind(g)]));
  return json({ ok: true, name: gen });
}

// ===== LOGIN =====
// Halaman login ada di dalam aplikasi. Username & kata sandi bawaan di bawah; dapat diganti lewat
// Workers > Settings > Variables and secrets: APP_USERNAME dan APP_PASSWORD (lalu deploy ulang).
const DEFAULT_USERNAME = 'senangbaca';
const DEFAULT_PASSWORD = '20100677';   // level Petugas: menu Data Kunjungan & Kelola Data tidak tampil
const DEFAULT_ADMIN_PASSWORD = 'admin';  // level Admin: semua menu (ganti lewat variabel APP_ADMIN_PASSWORD)
const COOKIE = 'sb_session', SESSION_DAYS = 30;
// File tanpa data pribadi yang boleh dibuka sebelum login (ikon, manifest, logo untuk halaman login).
const PUBLIC_FILES = new Set(['/manifest.webmanifest', '/sw.js', '/logo_perpustakaan.jpg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon-48.png', '/icon.ico', '/favicon.ico']);

const enc = new TextEncoder();
function sameText(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let k = 0; k < a.length; k++) diff |= a.charCodeAt(k) ^ b.charCodeAt(k % (b.length || 1));
  return diff === 0;
}
const creds = env => ({ user: env.APP_USERNAME || DEFAULT_USERNAME, pw: env.APP_PASSWORD || DEFAULT_PASSWORD, adminPw: env.APP_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD });
async function sign(env, text) {
  const { user, pw, adminPw } = creds(env);
  const key = await crypto.subtle.importKey('raw', enc.encode('sb2|' + user + '|' + pw + '|' + adminPw + '|' + (env.SESSION_SECRET || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
  return Array.from(sig).map(x => x.toString(16).padStart(2, '0')).join('');
}
// Sesi berisi peran: "admin" (semua menu) atau "petugas" (tanpa Data Kunjungan & Kelola Data).
async function makeSession(env, role) { const exp = String(Date.now() + SESSION_DAYS * 86400000); return exp + '.' + role + '.' + await sign(env, exp + '|' + role); }
// Mengembalikan peran ("admin" / "petugas") bila sesi sah, atau '' bila tidak ada sesi sah.
async function sessionRole(request, env) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return '';
  const [exp, role, sig] = m[1].split('.');
  if (!exp || !sig || (role !== 'admin' && role !== 'petugas') || !(Number(exp) > Date.now())) return '';
  return sameText(sig, await sign(env, exp + '|' + role)) ? role : '';
}
function cookieHeader(value, maxAge, secure) {
  return COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function loginPage(error) {
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Masuk — Perpustakaan Senang Baca</title><meta name="robots" content="noindex">
<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#166534"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#e0f2fe,#f0fdf4);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;padding:16px}
.card{width:100%;max-width:380px;background:#fff;border-radius:18px;box-shadow:0 10px 30px rgba(15,23,42,.12);padding:28px 24px}
.logo{display:block;width:84px;height:84px;object-fit:contain;margin:0 auto 10px}
h1{font-size:19px;text-align:center;margin:0 0 2px}p.sub{text-align:center;color:#64748b;font-size:13px;margin:0 0 18px}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 5px}
input{width:100%;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px}input:focus{outline:2px solid #38bdf8;border-color:#38bdf8}
.pw{position:relative}.pw button{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:none;color:#0369a1;font-size:12px;cursor:pointer;padding:6px}
.btn{width:100%;margin-top:18px;padding:12px;border:0;border-radius:10px;background:#0284c7;color:#fff;font-size:15px;font-weight:700;cursor:pointer}.btn:hover{background:#0369a1}
.inst{display:none;width:100%;margin-top:10px;padding:11px;border:1px solid #166534;border-radius:10px;background:#fff;color:#166534;font-size:14px;font-weight:700;cursor:pointer}
.err{background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:10px;padding:9px 11px;font-size:13px;margin-bottom:6px}
</style></head><body><form class="card" method="post" action="/__login" autocomplete="on">
<img class="logo" src="/logo_perpustakaan.jpg" alt="Logo">
<h1>Perpustakaan Senang Baca</h1><p class="sub">SDN Rorotan 01 — silakan masuk</p>
${error ? '<div class="err" role="alert">' + esc(error) + '</div>' : ''}
<label for="u">Username</label><input id="u" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
<label for="p">Kata sandi</label><div class="pw"><input id="p" name="password" type="password" autocomplete="current-password" required><button type="button" onclick="var i=document.getElementById('p');var s=i.type==='password';i.type=s?'text':'password';this.textContent=s?'Sembunyikan':'Tampilkan'">Tampilkan</button></div>
<button class="btn" type="submit">Masuk</button><button class="inst" id="sbInst" type="button">📲 Pasang aplikasi di HP</button></form>
<script>
(function(){var b=document.getElementById('sbInst'),dp=null;
if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js?v=110',{updateViaCache:'none'}).catch(function(){})}
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();dp=e;b.style.display='block'});
window.addEventListener('appinstalled',function(){dp=null;b.style.display='none'});
b.onclick=function(){if(dp){dp.prompt();dp.userChoice.then(function(){dp=null;b.style.display='none'})}};
})();
</script></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
async function handleLogin(request, env, secure) {
  let username = '', password = '';
  try { const f = await request.formData(); username = String(f.get('username') || '').trim(); password = String(f.get('password') || ''); } catch (e) { /* kosong */ }
  const { user, pw, adminPw } = creds(env);
  const userOk = sameText(username, user);
  const isAdmin = userOk & sameText(password, adminPw);
  const isPetugas = userOk & sameText(password, pw);
  const role = isAdmin ? 'admin' : (isPetugas ? 'petugas' : '');
  const ok = !!role;
  const viaFetch = request.headers.get('X-Requested-With') === 'fetch';
  if (!ok) { await new Promise(r => setTimeout(r, 900)); return viaFetch ? json({ ok: false, error: 'Username atau kata sandi salah.' }, 401) : loginPage('Username atau kata sandi salah.'); }
  if (viaFetch) return json({ ok: true, role }, 200, { 'Set-Cookie': cookieHeader(await makeSession(env, role), SESSION_DAYS * 86400, secure) });
  return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookieHeader(await makeSession(env, role), SESSION_DAYS * 86400, secure), 'Cache-Control': 'no-store' } });
}

// Permintaan halaman (bukan file/API) tanpa login harus selalu mendapat halaman login, bukan teks mentah.
// Tidak cukup mengandalkan header Accept: fetch() dari service worker memakai Accept: */*.
function wantsPage(request, p) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (p === '' || p === '/index.html') return true;
  const h = request.headers;
  return (h.get('Accept') || '').includes('text/html') || h.get('Sec-Fetch-Mode') === 'navigate' || h.get('Sec-Fetch-Dest') === 'document';
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '');
    const secure = url.protocol === 'https:';
    if (p === '/__login' && request.method === 'POST') return handleLogin(request, env, secure);
    if (p === '/logout') return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookieHeader('', 0, secure), 'Cache-Control': 'no-store' } });
    const role = await sessionRole(request, env);
    const authed = !!role;
    if (p === '/__session') return json({ ok: true, server: true, authed, role });
    if (!authed) {
      if (p.startsWith('/api/')) return json({ ok: false, error: 'Perlu login.' }, 401);
      if (PUBLIC_FILES.has(p)) return env.ASSETS.fetch(request);
      if (wantsPage(request, p)) return loginPage('');
      return new Response('Perlu login.', { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(request);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
    if (p === '/api/export-visits') return json({ ok: false, error: 'Tidak tersedia di Cloudflare; aplikasi memakai pembuat Excel bawaan browser.' }, 404);

    if (!env.DB) return json({ ok: false, error: 'Penyimpanan D1 belum dihubungkan. Tambahkan binding D1 bernama DB pada wrangler.jsonc (d1_databases), lalu deploy ulang.' }, 503);
    try {
      if (p === '/api/health') { const m = await readMeta(env.DB); return json({ ok: true, storage: 'D1', revision: Number(m.revision || 0), weight: Number(m.weight || 0), updatedAt: m.updated_at, login: true }); }
      if (p === '/api/history' && request.method === 'GET') { const m = await readMeta(env.DB); return json({ ok: true, current: Number(m.revision || 0), history: parseHistory(m).map(h => ({ rev: h.rev, at: h.at, weight: h.weight })).reverse() }); }
      if (p === '/api/state') {
        if (request.method === 'GET') return await handleStateGet(env.DB, url);
        if (request.method === 'PUT') return await handleStatePut(env.DB, request, ctx);
        return json({ error: 'Method not allowed' }, 405);
      }
      if (p === '/api/rescue' && request.method === 'POST') return await handleRescue(env.DB, request);
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ ok: false, error: 'Kesalahan penyimpanan server: ' + (e && e.message || e) }, 500);
    }
  }
};
