# Perpustakaan Senang Baca — SDN Rorotan 01

Aplikasi kunjungan perpustakaan. Berjalan di Cloudflare (Worker + Static Assets) dan menyimpan data
**permanen** di database Cloudflare D1, sehingga HP dan komputer yang login dengan akun yang sama
melihat data yang sama (tersinkronisasi otomatis).

Login bawaan (username sama: `senangbaca`):
- kata sandi `admin` -> Admin: semua menu.
- kata sandi `20100677` -> Petugas: menu Data Kunjungan, Laporan, Kelola Data, dan Backup Data tidak tampil.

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
Workers > senangbaca > Settings > Variables and secrets > tambah `APP_USERNAME`, `APP_PASSWORD` (petugas) dan `APP_ADMIN_PASSWORD` (admin), lalu deploy ulang.

## Pasang di PC / Laptop
Buka alamat aplikasi di Google Chrome atau Microsoft Edge, login, lalu klik tombol **💻 Pasang di PC/Laptop** di menu samping
(atau ikon "Pasang" di kolom alamat). Aplikasi akan punya ikon sendiri di Desktop / menu Start dan terbuka seperti program biasa.

## Hapus banyak data kunjungan
Menu Data Kunjungan: centang data yang ingin dihapus (atau centang kotak di judul kolom untuk satu halaman, atau
"Pilih semua hasil filter"), lalu klik **Hapus Terpilih**.

## Label buku permanen (v194)
Isi barcode label = No. Induk permanen tiap eksemplar (disimpan bersama data buku). Menghapus judul di katalog tidak mengubah
No. Induk judul lain, sehingga label yang sudah dicetak tetap terbaca sesuai judul bukunya. Nomor tidak dipakai ulang.

## Ikon di PC/Laptop
Bila ikon aplikasi menampilkan "This site can't be reached", buka aplikasi sekali lewat browser (alamat workers.dev), login, lalu
tutup dan buka lagi lewat ikon. Service worker v194 otomatis memperbarui salinan lama yang bermasalah.

## Status Guru (v198)
Pada Input Kunjungan, status Guru: kolom Kelas aktif (bawaan "Tidak Ada Kelas"). Bila kelas dipilih, daftar nama murid kelas itu muncul
dan murid bisa dipilih (tersimpan sebagai data Murid di kelasnya; guru tersimpan sebagai Guru). Bila "Tidak Ada Kelas", kolom murid
disembunyikan. "＋ Tambah Nama Pengunjung" tetap tersedia. Status lain tidak berubah.

## Unduhan PDF / Excel (v199)
PDF dan Excel dibuat langsung di browser lalu diunduh ke perangkat; file tersebut tidak pernah dikirim atau disimpan di Cloudflare.
Service worker v199 juga tidak lagi menyimpan file unduhan (PDF, Excel, ZIP, CSV, JSON, lampiran, atau file di atas 3 MB) ke cache perangkat.

## Hemat penyimpanan D1 (v200)
- Penyimpanan yang isinya sama persis dengan data aktif di server tidak lagi menulis salinan baru.
- Riwayat cadangan di D1 dikurangi: 3 salinan terbaru + 1 per hari selama 7 hari (sebelumnya 10 + 30 hari); salinan darurat 2 (sebelumnya 5).
- Data aktif tetap utuh dan permanen. Salinan lama yang melewati batas baru dihapus otomatis pada penyimpanan berikutnya.
- Ruang yang dibebaskan di D1 dipakai ulang oleh data berikutnya; angka ukuran di dashboard bisa tidak langsung turun.

## Menu Riwayat untuk petugas (v206)
Login petugas (kata sandi `20100677`): menu **Statistik** tidak tampil dan diganti menu **Riwayat** (daftar kunjungan terbaru, hanya lihat,
dengan pencarian nama, tanggal, dan status). Admin tetap melihat menu Statistik dan tidak melihat menu Riwayat. Fitur lain tidak berubah.
Urutan menu petugas: Dashboard | Daftar Kunjungan | Riwayat.

## Tambah data di bagian bawah (v207)
Kelola Data: murid baru dan barang baru kini ditambahkan di bagian paling bawah daftar (sebelumnya di paling atas). Guru/tenaga kependidikan
baru tetap di bagian bawah kelompok statusnya. No. Anggota yang sudah ada tidak berubah. Pengaturan lain tidak diubah.

## Menu Laporan untuk petugas (v208)
Login petugas (kata sandi `20100677`): menu **Laporan** (beserta tombol "Buka Rekap" di Dashboard) tidak tampil. Login admin tetap menampilkan semua menu. Fitur lain tidak diubah.

## Unduh PDF F4 dengan nomor pilihan sendiri (v209)
Unduhan PDF kertas F4 portrait kini bisa dibatasi pada nomor tertentu (acak), bukan hanya satu kelas / seluruh katalog. Kolom pilihan boleh dikosongkan
(= semua, seperti sebelumnya). Isi dengan angka dipisah koma atau rentang dengan tanda hubung, mis. `1,5,8` atau `3-6,10`.
- **Kartu Anggota Murid** (Kelola Data > Murid > Download Kartu Murid): pada baris kelas yang diinginkan, isi kolom *Pilih No.* (No. sama dengan kolom No pada tabel murid kelas itu). Contoh Kelas 4B: `1,5,8`.
- **Kartu Anggota Kepala Sekolah/Guru/Tendik**: kolom *Pilih No.* pada daftar yang diinginkan (nomor urut dalam daftar tersebut).
- **Label Buku (Satu File)**, **Katalog per Judul (Satu File)**, dan **Kartu Peminjaman**: isi kolom *pilih judul tertentu* dengan No. judul pada Katalog Buku. Bila diisi, rentang Dari/Sampai dan kotak pencarian diabaikan.
  Label dan kartu peminjaman memuat semua eksemplar judul terpilih; katalog per judul bawaannya satu kartu per judul (bisa diganti ke "sesuai jumlah buku").
Nomor yang tidak ada ditolak dengan pesan jelas. Nama file memuat nomor yang dipilih. Sistem lain tidak diubah.

## Menu Katalog Buku dirapikan (v210)
- Kolom *Download Katalog*, *Kartu Peminjaman*, dan *Label Buku* pada tabel dihapus. Unduhan tetap tersedia lewat tombol di atas tabel (PDF F4 satu file, semua / rentang / judul tertentu secara acak). Data katalog, No. Induk, dan label tidak berubah.
- Toolbar dikelompokkan (Excel dan PDF F4); lebar kolom tabel dirapikan.
- Import Katalog kini membaca file Excel hasil *Download Katalog* maupun template (baris judul kolom dicari otomatis, huruf besar/kecil dan spasi ganda diabaikan) dan meminta konfirmasi sebelum mengganti seluruh katalog.
- Template Excel: lebar kolom rapi dan kolom Jilid, Tahun, Nomor Klasifikasi, dan ISBN berformat teks.


## Kolom Kartu Anggota dihapus (v211)

Tabel Data Murid dan Data Kepala Sekolah/Guru/Tendik tidak lagi memiliki kolom Kartu Anggota. Kartu diunduh lewat tombol **Download Kartu Murid** dan **Download Semua Kartu Anggota** (PDF F4, bisa memilih nomor tertentu secara acak). Data anggota dan No. Anggota tidak berubah.

## Pilih kartu anggota dengan nama (v212)

Pada dialog unduh kartu anggota, isi nomor, rentang, dan/atau nama (dipisah koma). Sebagian nama boleh, asalkan hanya cocok dengan satu orang.

## Pilih kartu anggota dengan nama (v212)

Pada dialog unduh kartu anggota, isi nomor, rentang, dan/atau nama (dipisah koma). Sebagian nama boleh, asalkan hanya cocok dengan satu orang.

## Pilih katalog dengan judul buku (v213)

Label buku, katalog per judul, dan kartu peminjaman bisa dipilih dengan No. judul, rentang, dan/atau judul buku (dipisah koma).

## Hemat baca/tulis D1 (v214)
- Tab yang tersembunyi/diminimalkan tidak lagi memeriksa server (kecuali masih ada data yang belum terkirim).
- Bila 5 menit tidak disentuh, pemeriksaan server menjadi tiap 60 detik (semula 20 detik). Begitu disentuh, langsung diperiksa.
- Pengiriman yang gagal diulang dengan jeda 20, 40, 80 detik, dan seterusnya (maks. 5 menit).
- Data yang isinya sama dengan server tidak ditulis ulang, walaupun perangkat memakai nomor revisi lama.
- Salinan darurat saat bentrok hanya dibuat bila data master (murid, buku, barang, dll.) berbeda.
- Data yang sama tidak dibaca ulang dari D1 selama Worker masih aktif; pemeriksaan tabel hanya dilakukan bila tabel belum ada.
Format data di D1 tidak berubah.

## Hemat seperti Daftar Hadir (v215)
- Cek server tiap 1 menit (5 menit bila didiamkan).
- Cadangan riwayat maks. tiap 30 menit (segera bila data menyusut tajam) dan dipadatkan (gzip).
