CREATE TABLE IF NOT EXISTS snapshots (
 app TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('imported','live')),
 captured_at INTEGER NOT NULL, records TEXT NOT NULL CHECK(json_valid(records)),
 actor TEXT NOT NULL, PRIMARY KEY(app,source)
);
CREATE TABLE IF NOT EXISTS sync_tickets (
 digest TEXT PRIMARY KEY, app TEXT NOT NULL, actor TEXT NOT NULL,
 expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE INDEX IF NOT EXISTS tickets_expiry ON sync_tickets(expires_at);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL,
 actor TEXT NOT NULL, operation TEXT NOT NULL, app TEXT, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_sessions (
 session_ref TEXT PRIMARY KEY, actor TEXT NOT NULL, observed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_time ON audit(at DESC);
