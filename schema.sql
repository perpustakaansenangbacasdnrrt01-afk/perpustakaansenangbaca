-- Skema Database D1 Perpustakaan "Senang Baca" (Teroptimasi Index & Anti Read/Write Spike)

CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'murid',      -- 'murid' | 'guru' | 'umum'
    kelas TEXT DEFAULT '',
    active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_code TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    author TEXT DEFAULT '',
    category TEXT DEFAULT '',
    stock INTEGER DEFAULT 1,
    active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visit_date TEXT NOT NULL,       -- Format YYYY-MM-DD
    member_id INTEGER NOT NULL,
    purpose TEXT DEFAULT 'membaca',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
    UNIQUE(visit_date, member_id)   -- Cegah duplikasi kunjungan di hari yang sama & buat composite index
);

CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL,
    book_id INTEGER NOT NULL,
    loan_date TEXT NOT NULL,        -- Format YYYY-MM-DD
    due_date TEXT NOT NULL,         -- Format YYYY-MM-DD
    return_date TEXT DEFAULT NULL,
    status TEXT CHECK(status IN ('dipinjam', 'kembali')) DEFAULT 'dipinjam',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

-- Index tambahan agar query harian, katalog, dan peminjaman tidak melakukan full table scan
CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visit_date);
CREATE INDEX IF NOT EXISTS idx_visits_member ON visits(member_id);
CREATE INDEX IF NOT EXISTS idx_loans_status_date ON loans(status, loan_date);
CREATE INDEX IF NOT EXISTS idx_loans_member ON loans(member_id);
CREATE INDEX IF NOT EXISTS idx_members_active_kelas ON members(active, kelas);
CREATE INDEX IF NOT EXISTS idx_books_active_title ON books(active, title);
