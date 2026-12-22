-- Additive, isolated tables only. No changes to existing Hasani application tables.
CREATE SCHEMA IF NOT EXISTS hasani_iam;
CREATE TABLE IF NOT EXISTS hasani_iam.snapshots (
 app TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('imported','live')),
 captured_at BIGINT NOT NULL, records JSONB NOT NULL,
 actor TEXT NOT NULL, PRIMARY KEY(app,source)
);
CREATE TABLE IF NOT EXISTS hasani_iam.sync_tickets (
 digest TEXT PRIMARY KEY, app TEXT NOT NULL, actor TEXT NOT NULL,
 expires_at BIGINT NOT NULL, used_at BIGINT
);
CREATE INDEX IF NOT EXISTS tickets_expiry ON hasani_iam.sync_tickets(expires_at);
CREATE TABLE IF NOT EXISTS hasani_iam.audit (
 id BIGSERIAL PRIMARY KEY, at BIGINT NOT NULL,
 actor TEXT NOT NULL, operation TEXT NOT NULL, app TEXT, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hasani_iam.access_sessions (
 session_ref TEXT PRIMARY KEY, actor TEXT NOT NULL, observed_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS hasani_iam.sessions (
 digest TEXT PRIMARY KEY, actor TEXT NOT NULL, auth_version TEXT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON hasani_iam.sessions(expires_at);
CREATE TABLE IF NOT EXISTS hasani_iam.login_rate (
 actor TEXT PRIMARY KEY, window_start BIGINT NOT NULL, attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hasani_iam.mfa_replay (
 actor TEXT NOT NULL, auth_version TEXT NOT NULL, last_step BIGINT NOT NULL,
 PRIMARY KEY(actor,auth_version)
);
CREATE INDEX IF NOT EXISTS audit_time ON hasani_iam.audit(at DESC);

-- SSO pilot grants and session bindings; revoking an IAM session cascades.
CREATE TABLE IF NOT EXISTS hasani_iam.sso_codes (
 digest TEXT PRIMARY KEY, session_ref TEXT NOT NULL REFERENCES hasani_iam.sessions(digest) ON DELETE CASCADE,
 account_id TEXT NOT NULL, binding TEXT NOT NULL, challenge TEXT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS hasani_iam.sso_links (
 session_hash TEXT PRIMARY KEY, session_ref TEXT NOT NULL REFERENCES hasani_iam.sessions(digest) ON DELETE CASCADE,
 account_id TEXT NOT NULL, binding TEXT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sso_codes_session ON hasani_iam.sso_codes(session_ref);
CREATE INDEX IF NOT EXISTS sso_links_session ON hasani_iam.sso_links(session_ref);
