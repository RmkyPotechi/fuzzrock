CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK(type IN ('news','event')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  event_datetime TEXT,
  place TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_config (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  eyebrow TEXT NOT NULL DEFAULT 'LIGHT MUSIC CLUB',
  title_line1 TEXT NOT NULL DEFAULT '音を合わせる。',
  title_line2 TEXT NOT NULL DEFAULT '予定も、ひとつに。',
  description TEXT NOT NULL DEFAULT '練習・ライブ・集合時間から、班からのお知らせまで。\nここを見れば、次に何をするかすぐ分かる。',
  site_name TEXT NOT NULL DEFAULT '軽音班',
  site_subname TEXT NOT NULL DEFAULT 'KEION PORTAL'
);

INSERT OR IGNORE INTO site_config(id) VALUES (1);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_posts_type_date ON posts(type, event_datetime);
