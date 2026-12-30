const path = require("path");
const fs = require("fs");
const { hashPassword, loadEnvFile } = require("./auth");

loadEnvFile();

const TURSO_DATABASE_URL = (process.env.TURSO_DATABASE_URL || "").trim();
const TURSO_AUTH_TOKEN = (process.env.TURSO_AUTH_TOKEN || "").trim();
const USE_TURSO = Boolean(TURSO_DATABASE_URL);

const DEFAULT_DB_PATH = path.join(__dirname, "data", "logs.db");
const DB_PATH = process.env.DB_PATH === ":memory:" ? ":memory:" : process.env.DB_PATH
  ? path.isAbsolute(process.env.DB_PATH)
    ? process.env.DB_PATH
    : path.resolve(path.join(__dirname, ".."), process.env.DB_PATH)
  : DEFAULT_DB_PATH;

let localDb = null;
let tursoClient = null;
let initPromise = null;

function sanitizeArgs(args) {
  if (args === undefined || args === null) return undefined;
  if (Array.isArray(args)) {
    return args.map((v) => (v === undefined ? null : v));
  }
  const clean = {};
  for (const [k, v] of Object.entries(args)) {
    clean[k] = v === undefined ? null : v;
  }
  return clean;
}

async function getBackendClient() {
  if (USE_TURSO) {
    if (!tursoClient) {
      const { createClient } = await import("@libsql/client");
      tursoClient = createClient({
        url: TURSO_DATABASE_URL,
        authToken: TURSO_AUTH_TOKEN || undefined,
      });
    }
    return { mode: "turso", client: tursoClient };
  }

  if (!localDb) {
    const Database = require("better-sqlite3");
    const dbDir = path.dirname(DB_PATH);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }
    localDb = new Database(DB_PATH);
    localDb.pragma("journal_mode = WAL");
    localDb.pragma("foreign_keys = ON");
  }
  return { mode: "local", client: localDb };
}

async function dbGet(sql, args) {
  const { mode, client } = await getBackendClient();
  const cleanArgs = sanitizeArgs(args);

  if (mode === "turso") {
    const res = await client.execute(
      cleanArgs !== undefined ? { sql, args: cleanArgs } : sql
    );
    return res.rows.length > 0 ? { ...res.rows[0] } : undefined;
  }

  const stmt = client.prepare(sql);
  if (Array.isArray(cleanArgs)) return stmt.get(...cleanArgs);
  if (cleanArgs !== undefined) return stmt.get(cleanArgs);
  return stmt.get();
}

async function dbAll(sql, args) {
  const { mode, client } = await getBackendClient();
  const cleanArgs = sanitizeArgs(args);

  if (mode === "turso") {
    const res = await client.execute(
      cleanArgs !== undefined ? { sql, args: cleanArgs } : sql
    );
    return res.rows.map((row) => ({ ...row }));
  }

  const stmt = client.prepare(sql);
  if (Array.isArray(cleanArgs)) return stmt.all(...cleanArgs);
  if (cleanArgs !== undefined) return stmt.all(cleanArgs);
  return stmt.all();
}

async function dbRun(sql, args) {
  const { mode, client } = await getBackendClient();
  const cleanArgs = sanitizeArgs(args);

  if (mode === "turso") {
    const res = await client.execute(
      cleanArgs !== undefined ? { sql, args: cleanArgs } : sql
    );
    return {
      changes: res.rowsAffected || 0,
      lastInsertRowid:
        res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
    };
  }

  const stmt = client.prepare(sql);
  const info = Array.isArray(cleanArgs)
    ? stmt.run(...cleanArgs)
    : cleanArgs !== undefined
      ? stmt.run(cleanArgs)
      : stmt.run();
  return {
    changes: info.changes,
    lastInsertRowid: Number(info.lastInsertRowid),
  };
}

async function dbExecScript(sqlText) {
  const { mode, client } = await getBackendClient();
  if (mode === "turso") {
    await client.executeMultiple(sqlText);
  } else {
    client.exec(sqlText);
  }
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    role TEXT NOT NULL CHECK(role IN ('ADMIN', 'ANALYST', 'AUDITOR')),
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  )`,
  `CREATE TABLE IF NOT EXISTS security_logs (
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
  )`,
  `CREATE TABLE IF NOT EXISTS verify_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    log_id TEXT NOT NULL,
    verified_at TEXT DEFAULT (datetime('now', 'localtime')),
    is_intact INTEGER NOT NULL,
    db_hash TEXT,
    blockchain_hash TEXT,
    verified_by TEXT DEFAULT 'system',
    FOREIGN KEY (log_id) REFERENCES security_logs(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS audit_trail (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    log_id TEXT,
    details TEXT,
    performed_at TEXT DEFAULT (datetime('now', 'localtime')),
    performed_by TEXT DEFAULT 'system'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)`,
  `CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON security_logs(timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_level ON security_logs(level)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_event_type ON security_logs(event_type)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_source_ip ON security_logs(source_ip)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_is_tampered ON security_logs(is_tampered)`,
  `CREATE INDEX IF NOT EXISTS idx_verify_log_id ON verify_history(log_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_performed_at ON audit_trail(performed_at)`,
];

/**
 * Khởi tạo schema database (hỗ trợ cả SQLite local và Turso Cloud)
 */
async function initDatabase() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const { mode, client } = await getBackendClient();
    if (mode === "turso") {
      await client.batch(
        SCHEMA_STATEMENTS.map((sql) => ({ sql })),
        "write"
      );
      console.log("Đã kết nối & khởi tạo Turso Cloud SQLite:", TURSO_DATABASE_URL);
    } else {
      client.exec(SCHEMA_STATEMENTS.join(";\n") + ";");
      console.log("Database SQLite local đã khởi tạo thành công tại:", DB_PATH);
    }
    // Migrate existing databases without assuming historical DB-only checks were on-chain.
    for (const [table, definitions] of Object.entries({
      security_logs: ["integrity TEXT DEFAULT 'pending'", "checked_at TEXT", "revision INTEGER DEFAULT 0", "demo_backup TEXT"],
      verify_history: ["integrity TEXT DEFAULT 'legacy'"]
    })) {
      const columns = await dbAll("PRAGMA table_info(" + table + ")");
      for (const def of definitions) {
        if (!columns.some(c => c.name === def.split(" ")[0])) {
          await dbRun("ALTER TABLE " + table + " ADD COLUMN " + def);
        }
      }
    }
    await dbRun(`CREATE TRIGGER IF NOT EXISTS invalidate_check AFTER UPDATE OF
      id,timestamp,level,source_ip,destination_ip,source_port,destination_port,protocol,
      event_type,description,username,action,status,raw_data,hash_sha256 ON security_logs
      BEGIN UPDATE security_logs SET integrity='pending', checked_at=NULL, revision=OLD.revision+1
      WHERE id=NEW.id; END`);
    await dbRun("CREATE TABLE IF NOT EXISTS scan_result (id INTEGER PRIMARY KEY, result TEXT NOT NULL)");
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

function getStorageInfo() {
  return {
    type: USE_TURSO ? "turso-cloud" : "sqlite-local",
    target: USE_TURSO ? TURSO_DATABASE_URL : DB_PATH,
    persistentOnCloud: USE_TURSO,
  };
}

// User operations

const userOps = {
  getAll: () =>
    dbAll(`
      SELECT id, username, full_name, email, role, is_active, last_login, created_at
      FROM users
      ORDER BY id ASC
    `),

  getById: (id) =>
    dbGet(
      `SELECT id, username, full_name, email, role, is_active, last_login, created_at
       FROM users WHERE id = ?`,
      [id]
    ),

  getByUsername: (username) =>
    dbGet(`SELECT * FROM users WHERE username = ?`, [username]),

  count: () => dbGet(`SELECT COUNT(*) as total FROM users`),

  insert: (data) =>
    dbRun(
      `INSERT INTO users (username, password_hash, full_name, email, role, is_active)
       VALUES (@username, @password_hash, @full_name, @email, @role, @is_active)`,
      data
    ),

  updateLastLogin: (id) =>
    dbRun(
      `UPDATE users SET last_login = datetime('now', 'localtime') WHERE id = ?`,
      [id]
    ),

  setActive: (data) =>
    dbRun(`UPDATE users SET is_active = @is_active WHERE id = @id`, data),
};

// Log operations

const logOps = {
  insert: (data) =>
    dbRun(
      `INSERT INTO security_logs (
        id, timestamp, level, source_ip, destination_ip,
        source_port, destination_port, protocol, event_type,
        description, username, action, status, raw_data, hash_sha256
      ) VALUES (
        @id, @timestamp, @level, @source_ip, @destination_ip,
        @source_port, @destination_port, @protocol, @event_type,
        @description, @username, @action, @status, @raw_data, @hash_sha256
      )`,
      data
    ),

  updateBlockchain: (data) =>
    dbRun(
      `UPDATE security_logs 
       SET blockchain_tx_hash = @blockchain_tx_hash,
           blockchain_block_number = @blockchain_block_number,
           blockchain_timestamp = @blockchain_timestamp,
           updated_at = datetime('now', 'localtime')
       WHERE id = @id`,
      data
    ),

  getAll: (data) =>
    dbAll(
      `SELECT * FROM security_logs ORDER BY timestamp DESC LIMIT @limit OFFSET @offset`,
      data
    ),

  getPendingBlockchain: () =>
    dbAll(
      `SELECT * FROM security_logs
       WHERE blockchain_tx_hash IS NULL AND hash_sha256 IS NOT NULL
       ORDER BY timestamp ASC`
    ),

  count: () => dbGet(`SELECT COUNT(*) as total FROM security_logs`),

  getById: (id) => dbGet(`SELECT * FROM security_logs WHERE id = ?`, [id]),

  editDemoRow: (log, fields, backup, summary) =>
    dbRun(`UPDATE security_logs SET username=?, action=?, level=?, description=?,
      demo_backup=?, is_tampered=1, tamper_description=?, tampered_at=datetime('now','localtime'),
      updated_at=datetime('now','localtime')
      WHERE id=? AND revision=? AND is_tampered=0`,
      [fields.username, fields.action, fields.level, fields.description,
       JSON.stringify(backup), summary, log.id, log.revision]),

  restoreDemoRow: (log, fields) =>
    dbRun(`UPDATE security_logs SET username=?, action=?, level=?, description=?,
      demo_backup=NULL, is_tampered=0, tamper_description=NULL, tampered_at=NULL,
      updated_at=datetime('now','localtime')
      WHERE id=? AND revision=? AND demo_backup IS NOT NULL`,
      [fields.username, fields.action, fields.level, fields.description, log.id, log.revision]),

  markTampered: (data) =>
    dbRun(
      `UPDATE security_logs 
       SET is_tampered = 1,
           tampered_at = datetime('now', 'localtime'),
           tamper_description = @tamper_description,
           description = @new_description,
           raw_data = @new_raw_data,
           updated_at = datetime('now', 'localtime')
       WHERE id = @id AND is_tampered = 0`,
      data
    ),

  restore: (data) =>
    dbRun(
      `UPDATE security_logs
       SET is_tampered = 0,
           tampered_at = NULL,
           tamper_description = NULL,
           description = @original_description,
           raw_data = @original_raw_data,
           updated_at = datetime('now', 'localtime')
       WHERE id = @id`,
      data
    ),

  getStats: () =>
    dbGet(`
      SELECT 
        COUNT(*) as total,
        COALESCE(SUM(CASE WHEN level = 'CRITICAL' THEN 1 ELSE 0 END), 0) as critical,
        COALESCE(SUM(CASE WHEN level = 'ERROR' THEN 1 ELSE 0 END), 0) as error,
        COALESCE(SUM(CASE WHEN level = 'WARNING' THEN 1 ELSE 0 END), 0) as warning,
        COALESCE(SUM(CASE WHEN level = 'INFO' THEN 1 ELSE 0 END), 0) as info,
        COALESCE(SUM(CASE WHEN integrity = 'tampered' THEN 1 ELSE 0 END), 0) as tampered,
        COUNT(CASE WHEN integrity='verified' THEN 1 END) as verified,
        COUNT(CASE WHEN integrity='pending' THEN 1 END) as pending,
        COUNT(CASE WHEN integrity='unavailable' THEN 1 END) as unavailable,
        COALESCE(SUM(CASE WHEN blockchain_tx_hash IS NOT NULL THEN 1 ELSE 0 END), 0) as on_blockchain
      FROM security_logs
    `),

  getRecentByLevel: () =>
    dbAll(`
      SELECT 
        date(timestamp) as date,
        level,
        COUNT(*) as count
      FROM security_logs
      WHERE timestamp >= date('now', '-7 days')
      GROUP BY date(timestamp), level
      ORDER BY date ASC
    `),

  deleteLog: (id) => dbRun(`DELETE FROM security_logs WHERE id = ?`, [id]),
};

/**
 * Truy vấn logs có kết hợp tìm kiếm, lọc level, lọc trạng thái giả mạo và phân trang
 */
async function queryLogs({
  search = "",
  level = "",
  tampered = "",
  limit = 15,
  offset = 0,
}) {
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
    conditions.push("integrity = 'tampered'");
  } else if (tampered === "normal") {
    conditions.push("integrity = 'verified'");
  } else if (["pending","unavailable"].includes(tampered)) {
    conditions.push("integrity = @integrity");
    params.integrity = tampered;
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const totalRow = await dbGet(
    `SELECT COUNT(*) as total FROM security_logs ${whereClause}`,
    params
  );
  const logs = await dbAll(
    `SELECT * FROM security_logs ${whereClause} ORDER BY timestamp DESC LIMIT @limit OFFSET @offset`,
    { ...params, limit, offset }
  );

  return { logs, total: totalRow ? Number(totalRow.total) : 0 };
}

/**
 * Xóa log an toàn (xóa lịch sử verify liên quan trước)
 */
async function deleteLogSafe(logId) {
  const { mode, client } = await getBackendClient();
  if (mode === "turso") {
    await client.batch(
      [
        { sql: `DELETE FROM verify_history WHERE log_id = ?`, args: [logId] },
        { sql: `DELETE FROM security_logs WHERE id = ?`, args: [logId] },
      ],
      "write"
    );
    return;
  }

  const tx = client.transaction((id) => {
    client.prepare(`DELETE FROM verify_history WHERE log_id = ?`).run(id);
    return client.prepare(`DELETE FROM security_logs WHERE id = ?`).run(id);
  });
  return tx(logId);
}

// Verify history

const verifyOps = {
  insert: (data) =>
    dbRun(
      `INSERT INTO verify_history (log_id, is_intact, db_hash, blockchain_hash, verified_by, integrity)
       VALUES (@log_id, @is_intact, @db_hash, @blockchain_hash, @verified_by, @integrity)`,
      data
    ),

  getByLogId: (logId) =>
    dbAll(
      `SELECT * FROM verify_history WHERE log_id = ? ORDER BY id DESC LIMIT 10`,
      [logId]
    ),

  getRecent: () =>
    dbAll(`
      SELECT vh.*, sl.event_type, sl.level 
      FROM verify_history vh
      LEFT JOIN security_logs sl ON vh.log_id = sl.id
      ORDER BY vh.id DESC
      LIMIT 20
    `),
};

// Audit trail

const auditOps = {
  insert: (data) =>
    dbRun(
      `INSERT INTO audit_trail (action, log_id, details, performed_by)
       VALUES (@action, @log_id, @details, @performed_by)`,
      data
    ),

  getAll: () =>
    dbAll(`SELECT * FROM audit_trail ORDER BY performed_at DESC, id DESC LIMIT 100`),
};

// Default users seed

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
async function ensureDefaultUsers(adminPassword) {
  let created = 0;
  const accounts = adminPassword ? [{ ...DEFAULT_USERS[0], password: adminPassword }] : DEFAULT_USERS;
  for (const account of accounts) {
    const existing = await userOps.getByUsername(account.username);
    if (!existing) {
      await userOps.insert({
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
    console.log(`Đã khởi tạo ${created} tài khoản`);
  }
  return created;
}

module.exports = {
  DB_PATH,
  USE_TURSO,
  getStorageInfo,
  dbExecScript, dbAll, dbRun, dbGet,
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
