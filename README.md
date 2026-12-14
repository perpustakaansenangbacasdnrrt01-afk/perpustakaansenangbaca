# Perpustakaan Senang Baca — SDN Rorotan 01

Aplikasi kunjungan perpustakaan. Berjalan di Cloudflare (Worker + Static Assets) dan menyimpan data
**permanen** di database Cloudflare D1, sehingga HP dan komputer yang login dengan akun yang sama
melihat data yang sama (tersinkronisasi otomatis).

Login bawaan: username `senangbaca`, kata sandi `20100677`.

## Struktur repositori (harus persis begini, di bagian paling atas/root)
    wrangler.jsonc     <- pengaturan Cloudflare (database D1 dibuat otomatis)
    package.json
    src/index.js       <- login + penyimpanan D1
    public/            <- file aplikasi (index.html, gambar, dll)

## Deploy dari GitHub ke Cloudflare
1. Dashboard Cloudflare > Workers & Pages > Create > **Import a repository** (Connect to Git), pilih repositori ini.
2. Nama proyek: `senangbaca`. Build command: kosongkan. Deploy command: `npx wrangler deploy`. Klik Save and Deploy.
3. Saat deploy pertama, Cloudflare membuat database D1 `senangbaca-db` otomatis dan menghubungkannya (binding `DB`).
4. Buka alamat `https://senangbaca.<akun-anda>.workers.dev`, login, lalu cek `/api/health` : harus `"storage":"D1"`.

Setiap kali file di GitHub diubah, Cloudflare otomatis deploy ulang. Data di D1 tidak terhapus.

## Ganti username / kata sandi (opsional)
Workers > senangbaca > Settings > Variables and secrets > tambah `APP_USERNAME` dan `APP_PASSWORD`, lalu deploy ulang.

## Pasang di PC / Laptop
Buka alamat aplikasi di Google Chrome atau Microsoft Edge, login, lalu klik tombol **💻 Pasang di PC/Laptop** di menu samping
(atau ikon "Pasang" di kolom alamat). Aplikasi akan punya ikon sendiri di Desktop / menu Start dan terbuka seperti program biasa.

## Hapus banyak data kunjungan
Menu Data Kunjungan: centang data yang ingin dihapus (atau centang kotak di judul kolom untuk satu halaman, atau
"Pilih semua hasil filter"), lalu klik **Hapus Terpilih**.

## Sinkronisasi HP <-> Komputer (v192)
Perubahan di satu perangkat otomatis muncul di perangkat lain tanpa refresh: layar yang terbuka mengecek nomor revisi tiap 3 detik
(sangat ringan) dan langsung mengecek saat aplikasi dibuka kembali / jendela aktif / internet tersambung. Data dari perangkat lain
tidak diterapkan saat formulir Daftar Kunjungan sedang diisi; diterapkan setelah formulir disimpan atau dikosongkan.
Aplikasi dibuka langsung dari salinan tersimpan dan diperbarui di latar belakang (versi baru dipakai saat dibuka berikutnya).

Saat halaman di-refresh/dibuka, pengecekan dan pengunduhan data terbaru dimulai paling awal (paralel dengan pemuatan halaman), sehingga dashboard langsung menampilkan data terbaru (v193).
