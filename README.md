# Perpustakaan Senang Baca (Enhanced Cloudflare D1 Edition)

Aplikasi manajemen perpustakaan berbasis **Cloudflare Workers + D1 + PWA** yang sudah dioptimasi dengan:
1. **INDEX lengkap & Paginasi Ketat** (`LIMIT`/`OFFSET`) untuk menghemat *rows read* D1.
2. **SQLite FTS5 (Full-Text Search)** + *trigger* sinkronisasi otomatis agar pencarian judul, penulis, ISBN, dan kategori super cepat.
3. **Dual-Mode Barcode Scanner**: mendukung **kamera HP** (`html5-qrcode` untuk barcode garis EAN-13, EAN-8, Code 128, Code 39, & QR Code) sekaligus **scanner eksternal USB/Bluetooth** (mode HID keyboard).
4. **Indikator Jatuh Tempo & Kalkulasi Denda Otomatis** (default Rp 1.000/hari keterlambatan).
5. **Ekspor Laporan CSV** langsung dari browser untuk daftar buku dan riwayat peminjaman.
6. **Optimasi Cache PWA** pada `public/_headers` dan `public/sw.js`.

## Cara Deploy
1. Install dependensi: `npm install`
2. Buat database D1: `npx wrangler d1 create perpustakaan_db`
3. Salin `database_id` hasil perintah di atas ke `wrangler.jsonc`.
4. Jalankan skema database: `npm run db:init:remote`
5. Deploy aplikasi: `npm run deploy`
