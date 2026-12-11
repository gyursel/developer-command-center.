CREATE INDEX IF NOT EXISTS checks_expiry ON checks(at);
CREATE INDEX IF NOT EXISTS incidents_recent ON incidents(opened DESC);
CREATE INDEX IF NOT EXISTS session_expiry ON auth_sessions(expires);
CREATE INDEX IF NOT EXISTS attempt_expiry ON auth_attempts(expires);
