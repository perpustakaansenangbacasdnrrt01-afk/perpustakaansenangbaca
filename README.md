# Perpustakaan "Senang Baca" (Optimized Anti Read/Write Spike D1)

Paket ini difokuskan **hanya pada perbaikan efisiensi read dan write Cloudflare D1** tanpa mengubah fitur atau aset lain dari repositori Anda (`kartu_template_anggota.png`, `kartu_template_murid.png`, `kop_surat.jpg`, `logo_perpustakaan.jpg`, `katalog_full.tsv`, ikon PWA, dll.).

## Optimasi Utama yang Diterapkan
1. **Indexing Database (`schema.sql`)**:
   - `UNIQUE(visit_date, member_id)` mencegah duplikasi kunjungan harian.
   - Index `idx_visits_date`, `idx_loans_status_date`, `idx_members_active_kelas`, dan `idx_books_active_title` mencegah *full table scan*.
2. **Batch Write + Anti-Duplikasi (`src/index.js`)**:
   - Endpoint `POST /api/visits/batch` memakai `env.DB.batch()` dengan `ON CONFLICT(visit_date, member_id) DO NOTHING`.
3. **Pagination & Cache-Control**:
   - `/api/books` dan `/api/loans` dibatasi `LIMIT`/`OFFSET` agar tidak menarik seluruh tabel sekaligus.
   - `/api/members` memakai `Cache-Control: public, max-age=300` dan `/api/books` memakai `max-age=120`.
4. **Anti Infinite Loop (`public/sw.js`)**:
   - Tidak memaksa `skipWaiting()` agresif dan tidak meng-cache endpoint `/api/`.

## Cara Pasang (Tanpa Merusak Aset Lama)
1. Salin seluruh aset gambar/katalog lama dari folder `public/` Anda (seperti `katalog_full.tsv`, `kartu_template_*.png`, `logo_*.jpg`, `kop_surat.jpg`, dan ikon PWA) ke dalam folder `public/` paket ini.
2. Buat database D1 (jika belum ada):
   ```bash
   npx wrangler d1 create perpustakaan-senang-baca-db
   ```
3. Masukkan `database_id` ke `wrangler.jsonc`.
4. Jalankan skema dan index:
   ```bash
   npx wrangler d1 execute perpustakaan-senang-baca-db --file=./schema.sql --remote
   ```
5. Deploy:
   ```bash
   npx wrangler deploy
   ```
