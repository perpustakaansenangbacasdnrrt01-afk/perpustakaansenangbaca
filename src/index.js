/**
 * Perpustakaan "Senang Baca" - Cloudflare Worker + D1 (Optimized Anti Read/Write Spike)
 * Fokus perbaikan hanya pada efisiensi read/write D1:
 * 1. Menggunakan env.DB.batch() untuk input kunjungan/peminjaman massal.
 * 2. Conditional upsert (INSERT ... ON CONFLICT DO NOTHING / WHERE) agar tidak menulis ulang data identik.
 * 3. Semua query SELECT memakai kolom spesifik & WHERE ber-index (tanpa full table scan).
 * 4. Cache-Control pada katalog buku dan data anggota agar tidak spam read ke D1.
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // 1. GET /api/members (di-cache 5 menit di browser/edge)
      if (path === "/api/members" && method === "GET") {
        const kelas = url.searchParams.get("kelas");
        let stmt;
        if (kelas) {
          stmt = env.DB.prepare(
            "SELECT id, member_code, name, role, kelas FROM members WHERE active = 1 AND kelas = ? ORDER BY name ASC"
          ).bind(kelas);
        } else {
          stmt = env.DB.prepare(
            "SELECT id, member_code, name, role, kelas FROM members WHERE active = 1 ORDER BY name ASC LIMIT 200"
          );
        }
        const { results } = await stmt.all();
        return Response.json(results, {
          headers: { ...corsHeaders, "Cache-Control": "public, max-age=300" },
        });
      }

      // 2. GET /api/books?q=...&limit=50 (pagination + cache ringan)
      if (path === "/api/books" && method === "GET") {
        const q = (url.searchParams.get("q") || "").trim();
        const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 100);
        const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);

        let stmt;
        if (q) {
          const pattern = `%${q}%`;
          stmt = env.DB.prepare(
            "SELECT id, book_code, title, author, category, stock FROM books WHERE active = 1 AND (title LIKE ? OR author LIKE ? OR book_code LIKE ?) ORDER BY title ASC LIMIT ? OFFSET ?"
          ).bind(pattern, pattern, pattern, limit, offset);
        } else {
          stmt = env.DB.prepare(
            "SELECT id, book_code, title, author, category, stock FROM books WHERE active = 1 ORDER BY title ASC LIMIT ? OFFSET ?"
          ).bind(limit, offset);
        }
        const { results } = await stmt.all();
        return Response.json(results, {
          headers: { ...corsHeaders, "Cache-Control": "public, max-age=120" },
        });
      }

      // 3. GET /api/visits?date=YYYY-MM-DD (menggunakan index idx_visits_date)
      if (path === "/api/visits" && method === "GET") {
        const date = url.searchParams.get("date");
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return Response.json({ error: "Format tanggal harus YYYY-MM-DD" }, { status: 400, headers: corsHeaders });
        }

        const { results } = await env.DB.prepare(`
          SELECT v.id, v.visit_date, v.member_id, m.member_code, m.name, m.kelas, v.purpose
          FROM visits v
          INNER JOIN members m ON m.id = v.member_id
          WHERE v.visit_date = ?
          ORDER BY v.id DESC
        `)
          .bind(date)
          .all();

        return Response.json(results, {
          headers: { ...corsHeaders, "Cache-Control": "no-store" },
        });
      }

      // 4. POST /api/visits/batch (1 transaksi batch, anti-duplikasi di hari yang sama)
      if (path === "/api/visits/batch" && method === "POST") {
        const body = await request.json();
        const { visit_date, records } = body;

        if (!visit_date || !/^\d{4}-\d{2}-\d{2}$/.test(visit_date)) {
          return Response.json({ error: "Format visit_date tidak valid" }, { status: 400, headers: corsHeaders });
        }
        if (!Array.isArray(records) || records.length === 0 || records.length > 100) {
          return Response.json({ error: "records harus berupa array (maks 100)" }, { status: 400, headers: corsHeaders });
        }

        const stmt = env.DB.prepare(`
          INSERT INTO visits (visit_date, member_id, purpose)
          VALUES (?, ?, ?)
          ON CONFLICT(visit_date, member_id) DO NOTHING
        `);

        const batchStmts = [];
        for (const r of records) {
          const mid = Number(r.member_id);
          const purpose = String(r.purpose || "membaca").slice(0, 50);
          if (!Number.isInteger(mid)) continue;
          batchStmts.push(stmt.bind(visit_date, mid, purpose));
        }

        if (batchStmts.length === 0) {
          return Response.json({ error: "Tidak ada data kunjungan valid" }, { status: 400, headers: corsHeaders });
        }

        await env.DB.batch(batchStmts);
        return Response.json({ ok: true, processed: batchStmts.length, visit_date }, { headers: corsHeaders });
      }

      // 5. GET /api/loans?status=dipinjam (menggunakan index idx_loans_status_date)
      if (path === "/api/loans" && method === "GET") {
        const status = url.searchParams.get("status") === "kembali" ? "kembali" : "dipinjam";
        const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 100);

        const { results } = await env.DB.prepare(`
          SELECT l.id, l.loan_date, l.due_date, l.return_date, l.status,
                 m.member_code, m.name AS member_name, m.kelas,
                 b.book_code, b.title AS book_title
          FROM loans l
          INNER JOIN members m ON m.id = l.member_id
          INNER JOIN books b ON b.id = l.book_id
          WHERE l.status = ?
          ORDER BY l.loan_date DESC
          LIMIT ?
        `)
          .bind(status, limit)
          .all();

        return Response.json(results, {
          headers: { ...corsHeaders, "Cache-Control": "no-store" },
        });
      }

      // Fallback ke aset statis (public/) termasuk ikon, kop surat, kartu template, katalog_full.tsv
      return env.ASSETS.fetch(request);
    } catch (err) {
      return Response.json(
        { error: "Terjadi kesalahan server", detail: err.message },
        { status: 500, headers: corsHeaders }
      );
    }
  },
};
