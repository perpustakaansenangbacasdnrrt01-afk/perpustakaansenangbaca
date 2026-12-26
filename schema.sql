-- =====================================================================
-- Skema Database Cloudflare D1 - Perpustakaan Senang Baca (Optimized)
-- Fitur: INDEX lengkap, SQLite FTS5 untuk pencarian hemat rows read
-- =====================================================================

-- 1. Tabel Buku
CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    isbn TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    category TEXT DEFAULT 'Umum',
    year INTEGER,
    stock_total INTEGER NOT NULL DEFAULT 1,
    stock_available INTEGER NOT NULL DEFAULT 1,
    location TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_books_isbn ON books(isbn);
CREATE INDEX IF NOT EXISTS idx_books_category ON books(category);
CREATE INDEX IF NOT EXISTS idx_books_title ON books(title);

-- 2. Tabel Virtual FTS5 (Full-Text Search) agar pencarian super cepat & hemat D1 rows read
CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(
    title,
    author,
    isbn,
    category,
    content='books',
    content_rowid='id'
);

-- Trigger sinkronisasi otomatis books -> books_fts
CREATE TRIGGER IF NOT EXISTS books_ai AFTER INSERT ON books BEGIN
    INSERT INTO books_fts(rowid, title, author, isbn, category)
    VALUES (new.id, new.title, new.author, new.isbn, new.category);
END;

CREATE TRIGGER IF NOT EXISTS books_ad AFTER DELETE ON books BEGIN
    INSERT INTO books_fts(books_fts, rowid, title, author, isbn, category)
    VALUES ('delete', old.id, old.title, old.author, old.isbn, old.category);
END;

CREATE TRIGGER IF NOT EXISTS books_au AFTER UPDATE ON books BEGIN
    INSERT INTO books_fts(books_fts, rowid, title, author, isbn, category)
    VALUES ('delete', old.id, old.title, old.author, old.isbn, old.category);
    INSERT INTO books_fts(rowid, title, author, isbn, category)
    VALUES (new.id, new.title, new.author, new.isbn, new.category);
END;

-- 3. Tabel Anggota
CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    class_or_dept TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_members_code ON members(member_code);
CREATE INDEX IF NOT EXISTS idx_members_name ON members(name);

-- 4. Tabel Transaksi Peminjaman
CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    borrowed_at TEXT NOT NULL DEFAULT (date('now', 'localtime')),
    due_date TEXT NOT NULL,
    returned_at TEXT,
    status TEXT NOT NULL DEFAULT 'dipinjam' CHECK(status IN ('dipinjam', 'kembali')),
    fine_amount INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (book_id) REFERENCES books(id),
    FOREIGN KEY (member_id) REFERENCES members(id)
);

CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
CREATE INDEX IF NOT EXISTS idx_loans_due_date ON loans(due_date);
CREATE INDEX IF NOT EXISTS idx_loans_book_id ON loans(book_id);
CREATE INDEX IF NOT EXISTS idx_loans_member_id ON loans(member_id);

-- 5. Data Contoh Awal
INSERT OR IGNORE INTO books (isbn, title, author, category, year, stock_total, stock_available, location) VALUES
('9786020332956', 'Laskar Pelangi', 'Andrea Hirata', 'Fiksi', 2005, 5, 5, 'Rak A1'),
('9789799101532', 'Bumi Manusia', 'Pramoedya Ananta Toer', 'Sastra', 1980, 4, 4, 'Rak A2'),
('9786020633176', 'Atomic Habits', 'James Clear', 'Pengembangan Diri', 2018, 3, 3, 'Rak B1');

INSERT OR IGNORE INTO members (member_code, name, phone, class_or_dept) VALUES
('AGT-001', 'Budi Santoso', '081234567890', 'XII IPA 1'),
('AGT-002', 'Siti Rahma', '081298765432', 'XI IPS 2');
