const FINE_PER_DAY = 1000; // Denda keterlambatan Rp 1.000 / hari
const DEFAULT_LOAN_DAYS = 7;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function calcLateDays(dueDateStr, returnedAtStr = null) {
  const due = new Date(dueDateStr + "T00:00:00");
  const compare = returnedAtStr ? new Date(returnedAtStr + "T00:00:00") : new Date();
  compare.setHours(0, 0, 0, 0);
  const diffMs = compare.getTime() - due.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const method = request.method;

    // 1. Statistik Ringkas
    if (pathname === "/api/stats" && method === "GET") {
      const [books, members, activeLoans, overdueLoans] = await env.DB.batch([
        env.DB.prepare("SELECT COUNT(*) as total, COALESCE(SUM(stock_available), 0) as available FROM books"),
        env.DB.prepare("SELECT COUNT(*) as total FROM members"),
        env.DB.prepare("SELECT COUNT(*) as total FROM loans WHERE status = 'dipinjam'"),
        env.DB.prepare("SELECT COUNT(*) as total FROM loans WHERE status = 'dipinjam' AND due_date < date('now', 'localtime')"),
      ]);
      return json({
        total_books: books.results[0].total,
        available_copies: books.results[0].available,
        total_members: members.results[0].total,
        active_loans: activeLoans.results[0].total,
        overdue_loans: overdueLoans.results[0].total,
      });
    }

    // 2. Daftar / Pencarian Buku (FTS5 + Pagination)
    if (pathname === "/api/books" && method === "GET") {
      const q = (searchParams.get("q") || "").trim();
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
      const offset = (page - 1) * limit;

      if (q) {
        // Bersihkan karakter khusus FTS5 lalu tambahkan prefix wildcard *
        const ftsQuery = q
          .replace(/[^\w\s]/g, " ")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => `"${t}"*`)
          .join(" AND ");

        if (ftsQuery) {
          const { results } = await env.DB.prepare(
            `SELECT b.* FROM books b
             JOIN books_fts f ON b.id = f.rowid
             WHERE books_fts MATCH ?
             ORDER BY rank
             LIMIT ? OFFSET ?`
          )
            .bind(ftsQuery, limit, offset)
            .all();
          return json({ data: results, page, limit });
        }
      }

      const { results } = await env.DB.prepare(
        "SELECT * FROM books ORDER BY id DESC LIMIT ? OFFSET ?"
      )
        .bind(limit, offset)
        .all();

      return json({ data: results, page, limit });
    }

    // 3. Cari Buku Berdasarkan ISBN / Barcode (Sangat cepat karena INDEX unik)
    if (pathname.startsWith("/api/books/isbn/") && method === "GET") {
      const isbn = decodeURIComponent(pathname.replace("/api/books/isbn/", "")).trim();
      const book = await env.DB.prepare("SELECT * FROM books WHERE isbn = ?").bind(isbn).first();
      if (!book) return json({ error: "Buku dengan barcode/ISBN tersebut tidak ditemukan." }, 404);
      return json(book);
    }

    // 4. Tambah Buku Baru
    if (pathname === "/api/books" && method === "POST") {
      const body = await request.json();
      const { isbn, title, author, category = "Umum", year = null, stock_total = 1, location = "" } = body;
      if (!isbn || !title || !author) {
        return json({ error: "ISBN, judul, dan penulis wajib diisi." }, 400);
      }
      const stock = Math.max(1, parseInt(stock_total, 10) || 1);
      try {
        await env.DB.prepare(
          `INSERT INTO books (isbn, title, author, category, year, stock_total, stock_available, location)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(isbn.trim(), title.trim(), author.trim(), category.trim(), year, stock, stock, location.trim())
          .run();
        return json({ message: "Buku berhasil ditambahkan." }, 201);
      } catch (e) {
        return json({ error: "ISBN sudah terdaftar atau data tidak valid." }, 400);
      }
    }

    // 5. Hapus Buku
    if (pathname.startsWith("/api/books/") && method === "DELETE") {
      const id = pathname.replace("/api/books/", "");
      await env.DB.prepare("DELETE FROM books WHERE id = ?").bind(id).run();
      return json({ message: "Buku berhasil dihapus." });
    }

    // 6. Anggota (List & Tambah)
    if (pathname === "/api/members" && method === "GET") {
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));
      const offset = (page - 1) * limit;
      const { results } = await env.DB.prepare(
        "SELECT * FROM members ORDER BY id DESC LIMIT ? OFFSET ?"
      )
        .bind(limit, offset)
        .all();
      return json({ data: results, page, limit });
    }

    if (pathname === "/api/members" && method === "POST") {
      const body = await request.json();
      const { member_code, name, phone = "", class_or_dept = "" } = body;
      if (!member_code || !name) {
        return json({ error: "Kode anggota dan nama wajib diisi." }, 400);
      }
      try {
        await env.DB.prepare(
          "INSERT INTO members (member_code, name, phone, class_or_dept) VALUES (?, ?, ?, ?)"
        )
          .bind(member_code.trim(), name.trim(), phone.trim(), class_or_dept.trim())
          .run();
        return json({ message: "Anggota berhasil ditambahkan." }, 201);
      } catch (e) {
        return json({ error: "Kode anggota sudah terdaftar." }, 400);
      }
    }

    // 7. Daftar Peminjaman (Otomatis hitung keterlambatan & estimasi denda)
    if (pathname === "/api/loans" && method === "GET") {
      const status = searchParams.get("status") || "all";
      const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
      const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "30", 10)));
      const offset = (page - 1) * limit;

      let query = `
        SELECT l.*, b.isbn, b.title as book_title, m.member_code, m.name as member_name
        FROM loans l
        JOIN books b ON l.book_id = b.id
        JOIN members m ON l.member_id = m.id
      `;
      const params = [];
      if (status === "dipinjam" || status === "kembali") {
        query += " WHERE l.status = ?";
        params.push(status);
      }
      query += " ORDER BY l.id DESC LIMIT ? OFFSET ?";
      params.push(limit, offset);

      const { results } = await env.DB.prepare(query).bind(...params).all();
      const enriched = results.map((row) => {
        const lateDays =
          row.status === "dipinjam"
            ? calcLateDays(row.due_date)
            : calcLateDays(row.due_date, row.returned_at);
        const estimatedFine = row.status === "dipinjam" ? lateDays * FINE_PER_DAY : row.fine_amount;
        return { ...row, late_days: lateDays, estimated_fine: estimatedFine };
      });
      return json({ data: enriched, page, limit, fine_per_day: FINE_PER_DAY });
    }

    // 8. Transaksi Pinjam Buku (Gunakan ISBN + Kode Anggota)
    if (pathname === "/api/loans" && method === "POST") {
      const body = await request.json();
      const { isbn, member_code, days = DEFAULT_LOAN_DAYS } = body;
      if (!isbn || !member_code) {
        return json({ error: "ISBN buku dan kode anggota wajib diisi." }, 400);
      }

      const book = await env.DB.prepare("SELECT * FROM books WHERE isbn = ?").bind(isbn.trim()).first();
      if (!book) return json({ error: "Buku tidak ditemukan." }, 404);
      if (book.stock_available <= 0) return json({ error: "Stok buku sedang habis." }, 400);

      const member = await env.DB.prepare("SELECT * FROM members WHERE member_code = ?")
        .bind(member_code.trim())
        .first();
      if (!member) return json({ error: "Anggota tidak ditemukan." }, 404);

      const due = new Date();
      due.setDate(due.getDate() + (parseInt(days, 10) || DEFAULT_LOAN_DAYS));
      const dueDateStr = due.toISOString().split("T")[0];

      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO loans (book_id, member_id, due_date, status) VALUES (?, ?, ?, 'dipinjam')"
        ).bind(book.id, member.id, dueDateStr),
        env.DB.prepare(
          "UPDATE books SET stock_available = stock_available - 1 WHERE id = ?"
        ).bind(book.id),
      ]);

      return json({ message: `Berhasil meminjam "${book.title}" hingga ${dueDateStr}.` }, 201);
    }

    // 9. Pengembalian Buku
    if (pathname.startsWith("/api/loans/") && pathname.endsWith("/return") && method === "POST") {
      const id = pathname.split("/")[3];
      const loan = await env.DB.prepare("SELECT * FROM loans WHERE id = ?").bind(id).first();
      if (!loan) return json({ error: "Data peminjaman tidak ditemukan." }, 404);
      if (loan.status === "kembali") return json({ error: "Buku sudah dikembalikan." }, 400);

      const todayStr = new Date().toISOString().split("T")[0];
      const lateDays = calcLateDays(loan.due_date, todayStr);
      const fineAmount = lateDays * FINE_PER_DAY;

      await env.DB.batch([
        env.DB.prepare(
          "UPDATE loans SET status = 'kembali', returned_at = ?, fine_amount = ? WHERE id = ?"
        ).bind(todayStr, fineAmount, loan.id),
        env.DB.prepare(
          "UPDATE books SET stock_available = stock_available + 1 WHERE id = ?"
        ).bind(loan.book_id),
      ]);

      return json({
        message: "Buku berhasil dikembalikan.",
        late_days: lateDays,
        fine_amount: fineAmount,
      });
    }

    // 10. Ekspor Data (untuk diubah ke CSV di browser)
    if (pathname === "/api/export/books" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT isbn, title, author, category, year, stock_total, stock_available, location FROM books ORDER BY id DESC"
      ).all();
      return json({ data: results });
    }

    if (pathname === "/api/export/loans" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT l.id, b.isbn, b.title, m.member_code, m.name as member_name,
                l.borrowed_at, l.due_date, l.returned_at, l.status, l.fine_amount
         FROM loans l
         JOIN books b ON l.book_id = b.id
         JOIN members m ON l.member_id = m.id
         ORDER BY l.id DESC`
      ).all();
      return json({ data: results });
    }

    // Fallback ke aset statis (public/index.html, dll.)
    return env.ASSETS.fetch(request);
  },
};
