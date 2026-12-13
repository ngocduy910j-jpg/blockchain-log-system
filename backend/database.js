const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const { hashPassword, loadEnvFile } = require("./auth");

loadEnvFile();

// Đường dẫn database (hỗ trợ cấu hình qua DB_PATH)
const DEFAULT_DB_PATH = path.join(__dirname, "data", "logs.db");
const DB_PATH = process.env.DB_PATH
  ? path.isAbsolute(process.env.DB_PATH)
    ? process.env.DB_PATH
    : path.resolve(path.join(__dirname, ".."), process.env.DB_PATH)
  : DEFAULT_DB_PATH;
const DB_DIR = path.dirname(DB_PATH);

// Tạo thư mục data nếu chưa có
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

// Kết nối database
const db = new Database(DB_PATH);

// Bật WAL mode để performance tốt hơn
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

/**
 * Khởi tạo schema database
 */
function initDatabase() {
  // Bảng người dùng & phân quyền
  db.exec(`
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
    )
  `);

  // Bảng lưu log an ninh mạng
  db.exec(`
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
      is_tampered INTEGER DEFAULT 0,
      tampered_at TEXT,
      tamper_description TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);

  // Bảng lưu lịch sử verify
  db.exec(`
    CREATE TABLE IF NOT EXISTS verify_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT NOT NULL,
      verified_at TEXT DEFAULT (datetime('now', 'localtime')),
      is_intact INTEGER NOT NULL,
      db_hash TEXT,
      blockchain_hash TEXT,
      verified_by TEXT DEFAULT 'system',
      FOREIGN KEY (log_id) REFERENCES security_logs(id) ON DELETE CASCADE
    )
  `);

  // Bảng audit trail (không bao giờ bị xóa)
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_trail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      log_id TEXT,
      details TEXT,
      performed_at TEXT DEFAULT (datetime('now', 'localtime')),
      performed_by TEXT DEFAULT 'system'
    )
  `);

  // Index để tìm kiếm nhanh
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON security_logs(timestamp);
    CREATE INDEX IF NOT EXISTS idx_logs_level ON security_logs(level);
    CREATE INDEX IF NOT EXISTS idx_logs_event_type ON security_logs(event_type);
    CREATE INDEX IF NOT EXISTS idx_logs_source_ip ON security_logs(source_ip);
    CREATE INDEX IF NOT EXISTS idx_logs_is_tampered ON security_logs(is_tampered);
    CREATE INDEX IF NOT EXISTS idx_verify_log_id ON verify_history(log_id);
    CREATE INDEX IF NOT EXISTS idx_audit_performed_at ON audit_trail(performed_at);
  `);

  console.log("✅ Database đã khởi tạo thành công tại:", DB_PATH);
}

// Khởi tạo bảng ngay khi load module để prepare statements không bị lỗi
initDatabase();

// ==================== USER OPERATIONS ====================

const userOps = {
  getAll: db.prepare(`
    SELECT id, username, full_name, email, role, is_active, last_login, created_at
    FROM users
    ORDER BY id ASC
  `),

  getById: db.prepare(`
    SELECT id, username, full_name, email, role, is_active, last_login, created_at
    FROM users
    WHERE id = ?
  `),

  getByUsername: db.prepare(`
    SELECT * FROM users WHERE username = ?
  `),

  count: db.prepare(`SELECT COUNT(*) as total FROM users`),

  insert: db.prepare(`
    INSERT INTO users (username, password_hash, full_name, email, role, is_active)
    VALUES (@username, @password_hash, @full_name, @email, @role, @is_active)
  `),

  updateLastLogin: db.prepare(`
    UPDATE users SET last_login = datetime('now', 'localtime') WHERE id = ?
  `),

  setActive: db.prepare(`
    UPDATE users SET is_active = @is_active WHERE id = @id
  `),
};

// ==================== LOG OPERATIONS ====================

const logOps = {
  insert: db.prepare(`
    INSERT INTO security_logs (
      id, timestamp, level, source_ip, destination_ip,
      source_port, destination_port, protocol, event_type,
      description, username, action, status, raw_data, hash_sha256
    ) VALUES (
      @id, @timestamp, @level, @source_ip, @destination_ip,
      @source_port, @destination_port, @protocol, @event_type,
      @description, @username, @action, @status, @raw_data, @hash_sha256
    )
  `),

  updateBlockchain: db.prepare(`
    UPDATE security_logs 
    SET blockchain_tx_hash = @blockchain_tx_hash,
        blockchain_block_number = @blockchain_block_number,
        blockchain_timestamp = @blockchain_timestamp,
        updated_at = datetime('now', 'localtime')
    WHERE id = @id
  `),

  getAll: db.prepare(`
    SELECT * FROM security_logs 
    ORDER BY timestamp DESC 
    LIMIT @limit OFFSET @offset
  `),

  getPendingBlockchain: db.prepare(`
    SELECT * FROM security_logs
    WHERE blockchain_tx_hash IS NULL AND hash_sha256 IS NOT NULL
    ORDER BY timestamp ASC
  `),

  count: db.prepare(`SELECT COUNT(*) as total FROM security_logs`),

  getById: db.prepare(`SELECT * FROM security_logs WHERE id = ?`),

  markTampered: db.prepare(`
    UPDATE security_logs 
    SET is_tampered = 1,
        tampered_at = datetime('now', 'localtime'),
        tamper_description = @tamper_description,
        description = @new_description,
        raw_data = @new_raw_data,
        updated_at = datetime('now', 'localtime')
    WHERE id = @id
  `),

  restore: db.prepare(`
    UPDATE security_logs
    SET is_tampered = 0,
        tampered_at = NULL,
        tamper_description = NULL,
        description = @original_description,
        raw_data = @original_raw_data,
        updated_at = datetime('now', 'localtime')
    WHERE id = @id
  `),

  getStats: db.prepare(`
    SELECT 
      COUNT(*) as total,
      COALESCE(SUM(CASE WHEN level = 'CRITICAL' THEN 1 ELSE 0 END), 0) as critical,
      COALESCE(SUM(CASE WHEN level = 'ERROR' THEN 1 ELSE 0 END), 0) as error,
      COALESCE(SUM(CASE WHEN level = 'WARNING' THEN 1 ELSE 0 END), 0) as warning,
      COALESCE(SUM(CASE WHEN level = 'INFO' THEN 1 ELSE 0 END), 0) as info,
      COALESCE(SUM(CASE WHEN is_tampered = 1 THEN 1 ELSE 0 END), 0) as tampered,
      COALESCE(SUM(CASE WHEN blockchain_tx_hash IS NOT NULL THEN 1 ELSE 0 END), 0) as on_blockchain
    FROM security_logs
  `),

  getRecentByLevel: db.prepare(`
    SELECT 
      date(timestamp) as date,
      level,
      COUNT(*) as count
    FROM security_logs
    WHERE timestamp >= date('now', '-7 days')
    GROUP BY date(timestamp), level
    ORDER BY date ASC
  `),

  deleteLog: db.prepare(`DELETE FROM security_logs WHERE id = ?`),
};

/**
 * Truy vấn logs có kết hợp tìm kiếm, lọc level, lọc trạng thái giả mạo và phân trang chính xác
 */
function queryLogs({ search = "", level = "", tampered = "", limit = 15, offset = 0 }) {
  const conditions = [];
  const params = {};

  if (search) {
    conditions.push(
      "(description LIKE @query OR source_ip LIKE @query OR event_type LIKE @query OR username LIKE @query OR id LIKE @query)"
    );
    params.query = `%${search}%`;
  }
  if (level) {
    conditions.push("level = @level");
    params.level = level;
  }
  if (tampered === "tampered") {
    conditions.push("is_tampered = 1");
  } else if (tampered === "normal") {
    conditions.push("is_tampered = 0");
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const totalRow = db
    .prepare(`SELECT COUNT(*) as total FROM security_logs ${whereClause}`)
    .get(params);
  const logs = db
    .prepare(
      `SELECT * FROM security_logs ${whereClause} ORDER BY timestamp DESC LIMIT @limit OFFSET @offset`
    )
    .all({ ...params, limit, offset });

  return { logs, total: totalRow ? totalRow.total : 0 };
}

/**
 * Xóa log an toàn (xóa lịch sử verify liên quan trong cùng transaction)
 */
const deleteLogSafe = db.transaction((logId) => {
  db.prepare(`DELETE FROM verify_history WHERE log_id = ?`).run(logId);
  return logOps.deleteLog.run(logId);
});

// ==================== VERIFY HISTORY ====================

const verifyOps = {
  insert: db.prepare(`
    INSERT INTO verify_history (log_id, is_intact, db_hash, blockchain_hash, verified_by)
    VALUES (@log_id, @is_intact, @db_hash, @blockchain_hash, @verified_by)
  `),

  getByLogId: db.prepare(`
    SELECT * FROM verify_history WHERE log_id = ? ORDER BY verified_at DESC LIMIT 10
  `),

  getRecent: db.prepare(`
    SELECT vh.*, sl.event_type, sl.level 
    FROM verify_history vh
    LEFT JOIN security_logs sl ON vh.log_id = sl.id
    ORDER BY vh.verified_at DESC 
    LIMIT 20
  `),
};

// ==================== AUDIT TRAIL ====================

const auditOps = {
  insert: db.prepare(`
    INSERT INTO audit_trail (action, log_id, details, performed_by)
    VALUES (@action, @log_id, @details, @performed_by)
  `),

  getAll: db.prepare(`
    SELECT * FROM audit_trail ORDER BY performed_at DESC, id DESC LIMIT 100
  `),
};

// ==================== DEFAULT USERS SEED ====================

const DEFAULT_USERS = [
  {
    username: "admin",
    password: "admin123",
    full_name: "Quản Trị Viên Hệ Thống",
    email: "admin@blocklog.local",
    role: "ADMIN",
  },
  {
    username: "analyst",
    password: "analyst123",
    full_name: "Chuyên Viên An Ninh (SOC)",
    email: "analyst@blocklog.local",
    role: "ANALYST",
  },
  {
    username: "auditor",
    password: "auditor123",
    full_name: "Kiểm Toán Viên Bảo Mật",
    email: "auditor@blocklog.local",
    role: "AUDITOR",
  },
];

/**
 * Khởi tạo tài khoản mặc định cho các vai trò nếu chưa tồn tại
 */
function ensureDefaultUsers() {
  let created = 0;
  for (const account of DEFAULT_USERS) {
    const existing = userOps.getByUsername.get(account.username);
    if (!existing) {
      userOps.insert.run({
        username: account.username,
        password_hash: hashPassword(account.password),
        full_name: account.full_name,
        email: account.email,
        role: account.role,
        is_active: 1,
      });
      created++;
    }
  }
  if (created > 0) {
    console.log(`👤 Đã khởi tạo ${created} tài khoản mẫu (admin, analyst, auditor)`);
  }
  return created;
}

module.exports = {
  db,
  DB_PATH,
  initDatabase,
  userOps,
  logOps,
  verifyOps,
  auditOps,
  queryLogs,
  deleteLogSafe,
  ensureDefaultUsers,
  DEFAULT_USERS,
};
