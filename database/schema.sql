-- ============================================================================
-- BlockLog Guard - Database Schema (SQLite)
-- Hệ Thống Bảo Vệ Tính Toàn Vẹn Log An Ninh Mạng Bằng Blockchain
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Bảng người dùng & phân quyền (RBAC)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  role TEXT NOT NULL CHECK(role IN ('ADMIN', 'ANALYST', 'AUDITOR')),
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT DEFAULT (datetime('now', 'localtime'))
);

-- 2. Bảng lưu trữ log an ninh mạng
CREATE TABLE IF NOT EXISTS security_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('INFO', 'WARNING', 'ERROR', 'CRITICAL')),
  source_ip TEXT,
  destination_ip TEXT,
  source_port INTEGER,
  destination_port INTEGER,
  protocol TEXT,
  event_type TEXT NOT NULL,
  description TEXT NOT NULL,
  username TEXT,
  action TEXT,
  status TEXT CHECK(status IN ('SUCCESS', 'FAILED', 'BLOCKED', 'ALLOWED')),
  raw_data TEXT,
  hash_sha256 TEXT,
  blockchain_tx_hash TEXT,
  blockchain_block_number INTEGER,
  blockchain_timestamp TEXT,
  integrity TEXT DEFAULT 'pending',
  checked_at TEXT,
  revision INTEGER DEFAULT 0,
  is_tampered INTEGER DEFAULT 0,
  tampered_at TEXT,
  tamper_description TEXT,
  created_at TEXT DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT DEFAULT (datetime('now', 'localtime'))
);

-- 3. Bảng lưu lịch sử kiểm tra toàn vẹn (Verify History)
CREATE TABLE IF NOT EXISTS verify_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_id TEXT NOT NULL,
  verified_at TEXT DEFAULT (datetime('now', 'localtime')),
  integrity TEXT DEFAULT 'legacy',
  is_intact INTEGER NOT NULL,
  db_hash TEXT,
  blockchain_hash TEXT,
  verified_by TEXT DEFAULT 'system',
  FOREIGN KEY (log_id) REFERENCES security_logs(id) ON DELETE CASCADE
);

-- 4. Bảng Audit Trail (Nhật ký thao tác hệ thống)
CREATE TABLE IF NOT EXISTS audit_trail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  log_id TEXT,
  details TEXT,
  performed_at TEXT DEFAULT (datetime('now', 'localtime')),
  performed_by TEXT DEFAULT 'system'
);

-- 5. Indexes tối ưu truy vấn
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON security_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_logs_level ON security_logs(level);
CREATE INDEX IF NOT EXISTS idx_logs_event_type ON security_logs(event_type);
CREATE INDEX IF NOT EXISTS idx_logs_source_ip ON security_logs(source_ip);
CREATE INDEX IF NOT EXISTS idx_logs_is_tampered ON security_logs(is_tampered);
CREATE INDEX IF NOT EXISTS idx_verify_log_id ON verify_history(log_id);
CREATE INDEX IF NOT EXISTS idx_audit_performed_at ON audit_trail(performed_at);

CREATE TABLE IF NOT EXISTS scan_result (id INTEGER PRIMARY KEY, result TEXT NOT NULL);
