const express = require("express");
const cors = require("cors");
const path = require("path");
const {
  initDatabase,
  getStorageInfo,
  userOps,
  logOps,
  verifyOps,
  auditOps,
  queryLogs,
  deleteLogSafe,
  ensureDefaultUsers,
} = require("./database");
const {
  initBlockchain,
  getHashFromBlockchain,
  getBlockchainStatus,
} = require("./blockchain");
const { computeLogHash, generateLogId } = require("./utils");
const {
  loadEnvFile,
  hashPassword,
  verifyPassword,
  signToken,
  createAuthMiddleware,
} = require("./auth");
const { seedSampleLogs, syncPendingLogsToBlockchain } = require("./seedService");

loadEnvFile();

const integrity = require("./integrity");
const workflows = require("./workflows");
const app = express();
const PORT = process.env.PORT || 3000;
app.set("trust proxy", 1);

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (fwd) {
    return String(fwd).split(",")[0].trim();
  }
  const ip = req.ip || req.socket?.remoteAddress || "127.0.0.1";
  return String(ip).replace(/^::ffff:/, "");
}

/**
 * Tự động ghi nhận sự kiện an ninh phát sinh ngay trên chính website vào DB và Blockchain
 */
async function recordLiveSecurityLog(req, event) {
  try {
    const id = generateLogId();
    const timestamp = new Date().toISOString();
    const sourceIp = getClientIp(req);
    const protocol = (req.protocol || "http").toUpperCase();

    const logData = {
      id,
      timestamp,
      level: event.level || "INFO",
      source_ip: sourceIp,
      destination_ip: req.hostname || "localhost",
      source_port: null,
      destination_port: protocol === "HTTPS" ? 443 : Number(PORT),
      protocol,
      event_type: event.event_type,
      description: event.description,
      username: event.username || null,
      action: event.action || null,
      status: event.status || "ALLOWED",
      raw_data: JSON.stringify({
        source: "blocklog-web-live",
        method: req.method,
        path: req.originalUrl || req.path,
        userAgent: req.headers["user-agent"] || "",
        ...(event.extra || {}),
      }),
      hash_sha256: null,
    };

    const hash = computeLogHash(logData);
    logData.hash_sha256 = hash;
    await workflows.save(logData);
  } catch (err) {
    console.warn("Không thể ghi live security log:", err.message);
  }
}

const { requireAuth, requireRole } = createAuthMiddleware(userOps, {
  onForbidden: async (req, allowedRoles) => {
    await recordLiveSecurityLog(req, {
      level: "ERROR",
      event_type: "UNAUTHORIZED_ACCESS",
      description: `Truy cập trái phép tới ${req.method} ${req.originalUrl} bởi ${req.user.username} (${req.user.role})`,
      username: req.user.username,
      action: "RBAC_CHECK",
      status: "BLOCKED",
      extra: { requiredRoles: allowedRoles, userRole: req.user.role },
    });
  },
});

// Middleware
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Serve frontend static files
app.get("/vendor/chart.js", (_,res) => res.sendFile(path.join(__dirname, "../node_modules/chart.js/dist/chart.umd.js")));
app.use(express.static(path.join(__dirname, "../frontend")));

// Request logging
app.use((req, res, next) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.path}`);
  next();
});

// Health & Blockchain status

app.get("/api/health", (req, res) => {
  const storage = getStorageInfo();
  res.json({
    success: true,
    status: "ok",
    storageType: storage.type,
    temporaryDemo: Boolean(app.locals.temporaryDemo),
    demoLocked: Boolean(app.locals.demoLocked),
    persistentOnCloud: storage.persistentOnCloud,
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/blockchain/status
 * Lấy trạng thái kết nối blockchain
 */
app.get("/api/blockchain/status", async (req, res) => {
  try {
    const status = await getBlockchainStatus();
    res.json({ success: true, data: status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Authentication & Users

/**
 * POST /api/auth/register
 * Đăng ký tài khoản mới (tự động gán vai trò ANALYST hoặc AUDITOR, không cho tự đăng ký ADMIN)
 */
app.post("/api/auth/register", async (req, res) => {
  if (app.locals.onlineDemo) return res.status(403).json({ success: false, error: "Bản demo đã tắt đăng ký." });
  try {
    const { username, password, full_name, email, role } = req.body || {};

    if (!username || !password || !full_name) {
      return res.status(400).json({
        success: false,
        error: "Vui lòng điền đầy đủ họ tên, tên đăng nhập và mật khẩu",
      });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        error: "Tên đăng nhập dài 3–32 ký tự, chỉ gồm chữ, số và _ . -",
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        error: "Mật khẩu phải có ít nhất 6 ký tự",
      });
    }

    const requestedRole = role ? String(role).toUpperCase() : "ANALYST";
    if (requestedRole === "ADMIN") {
      await recordLiveSecurityLog(req, {
        level: "ERROR",
        event_type: "UNAUTHORIZED_ACCESS",
        description: `Phát hiện yêu cầu tự đăng ký quyền ADMIN từ tài khoản ${cleanUsername}`,
        username: cleanUsername,
        action: "REGISTER_PRIVILEGE_ESCALATION",
        status: "BLOCKED",
      });
      return res.status(403).json({
        success: false,
        error: "Không thể tự đăng ký vai trò ADMIN",
      });
    }

    const safeRole = ["ANALYST", "AUDITOR"].includes(requestedRole)
      ? requestedRole
      : "ANALYST";

    const existing = await userOps.getByUsername(cleanUsername);
    if (existing) {
      return res.status(409).json({
        success: false,
        error: "Tên đăng nhập này đã được sử dụng",
      });
    }

    const info = await userOps.insert({
      username: cleanUsername,
      password_hash: hashPassword(password),
      full_name: String(full_name).trim(),
      email: email ? String(email).trim() : null,
      role: safeRole,
      is_active: 1,
    });

    const createdUser = await userOps.getByUsername(cleanUsername);
    const userId = createdUser ? createdUser.id : info.lastInsertRowid;

    await userOps.updateLastLogin(userId);
    const token = signToken({
      sub: userId,
      username: cleanUsername,
      role: safeRole,
    });

    await auditOps.insert({
      action: "USER_REGISTERED",
      log_id: null,
      details: JSON.stringify({ role: safeRole }),
      performed_by: `${cleanUsername} (${safeRole})`,
    });

    res.status(201).json({
      success: true,
      message: "Đăng ký tài khoản thành công",
      data: {
        token,
        user: {
          id: userId,
          username: cleanUsername,
          full_name: String(full_name).trim(),
          email: email ? String(email).trim() : null,
          role: safeRole,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/auth/login
 * Đăng nhập và trả về JWT token
 */
app.post("/api/auth/login", async (req, res) => {
  if (app.locals.demoLocked) return res.status(503).json({ success: false, error: "Quản trị viên cần đặt DEMO_ADMIN_PASSWORD trên Render." });
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        error: "Vui lòng nhập tên đăng nhập và mật khẩu",
      });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    const user = await userOps.getByUsername(cleanUsername);
    if (!user || !verifyPassword(password, user.password_hash)) {
      await recordLiveSecurityLog(req, {
        level: "WARNING",
        event_type: "FAILED_LOGIN",
        description: `Đăng nhập thất bại vào hệ thống với tài khoản: ${cleanUsername}`,
        username: cleanUsername,
        action: "LOGIN_ATTEMPT",
        status: "FAILED",
      });
      return res.status(401).json({
        success: false,
        error: "Tên đăng nhập hoặc mật khẩu không chính xác",
      });
    }

    if (!user.is_active) {
      await recordLiveSecurityLog(req, {
        level: "WARNING",
        event_type: "FAILED_LOGIN",
        description: `Cố gắng đăng nhập vào tài khoản đang bị khóa: ${user.username}`,
        username: user.username,
        action: "LOGIN_ATTEMPT",
        status: "BLOCKED",
      });
      return res.status(403).json({
        success: false,
        error: "Tài khoản này đã bị vô hiệu hóa",
      });
    }

    await userOps.updateLastLogin(user.id);
    const token = signToken({
      sub: user.id,
      username: user.username,
      role: user.role,
    });

    await recordLiveSecurityLog(req, {
      level: "INFO",
      event_type: "USER_LOGIN",
      description: `Đăng nhập thành công vào hệ thống (${user.role})`,
      username: user.username,
      action: "LOGIN",
      status: "SUCCESS",
    });

    await auditOps.insert({
      action: "USER_LOGIN",
      log_id: null,
      details: JSON.stringify({ role: user.role }),
      performed_by: `${user.username} (${user.role})`,
    });

    res.json({
      success: true,
      message: "Đăng nhập thành công",
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/auth/me
 * Lấy thông tin người dùng hiện tại
 */
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ success: true, data: { user: req.user } });
});

/**
 * GET /api/users
 * Danh sách tài khoản (chỉ ADMIN)
 */
app.get("/api/users", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const users = await userOps.getAll();
    res.json({ success: true, data: users });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/users
 * Tạo tài khoản mới (chỉ ADMIN)
 */
app.post("/api/users", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const { username, password, full_name, email, role } = req.body || {};
    const validRoles = ["ADMIN", "ANALYST", "AUDITOR"];

    if (!username || !password || !full_name || !validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        error: "Thiếu thông tin hoặc vai trò không hợp lệ (ADMIN, ANALYST, AUDITOR)",
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        error: "Mật khẩu phải có ít nhất 6 ký tự",
      });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    if (await userOps.getByUsername(cleanUsername)) {
      return res.status(409).json({
        success: false,
        error: "Tên đăng nhập đã tồn tại",
      });
    }

    await userOps.insert({
      username: cleanUsername,
      password_hash: hashPassword(password),
      full_name: String(full_name).trim(),
      email: email ? String(email).trim() : null,
      role,
      is_active: 1,
    });

    await auditOps.insert({
      action: "USER_CREATED",
      log_id: null,
      details: JSON.stringify({ newUsername: cleanUsername, role }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    const created = await userOps.getByUsername(cleanUsername);
    const safeCreated = created
      ? {
          id: created.id,
          username: created.username,
          full_name: created.full_name,
          email: created.email,
          role: created.role,
          is_active: created.is_active,
          created_at: created.created_at,
        }
      : null;

    res.status(201).json({
      success: true,
      message: "Đã tạo tài khoản mới",
      data: safeCreated,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * PATCH /api/users/:id/toggle
 * Bật/tắt trạng thái hoạt động tài khoản (chỉ ADMIN)
 */
app.patch("/api/users/:id/toggle", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (targetId === req.user.id) {
      return res.status(400).json({
        success: false,
        error: "Không thể tự vô hiệu hóa tài khoản đang đăng nhập",
      });
    }

    const target = await userOps.getById(targetId);
    if (!target) {
      return res.status(404).json({ success: false, error: "Không tìm thấy tài khoản" });
    }

    const nextActive = target.is_active ? 0 : 1;
    await userOps.setActive({ id: targetId, is_active: nextActive });

    await auditOps.insert({
      action: "USER_STATUS_CHANGED",
      log_id: null,
      details: JSON.stringify({ targetUser: target.username, is_active: nextActive }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    res.json({
      success: true,
      message: nextActive ? "Đã kích hoạt tài khoản" : "Đã khóa tài khoản",
      data: { id: targetId, is_active: nextActive },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Log APIs

/**
 * POST /api/logs
 * Nhận log mới, tính hash SHA-256, lưu DB, ghi hash lên Blockchain (ADMIN, ANALYST)
 */
workflows.mount(app, requireAuth, requireRole);
app.post("/api/logs", requireAuth, requireRole("ADMIN", "ANALYST"), async (req, res) => {
  try {
    const {
      timestamp,
      level,
      source_ip,
      destination_ip,
      source_port,
      destination_port,
      protocol,
      event_type,
      description,
      username,
      action,
      status,
      raw_data,
    } = req.body;

    if (!level || !event_type || !description) {
      return res.status(400).json({
        success: false,
        error: "Thiếu thông tin bắt buộc: level, event_type, description",
      });
    }

    const id = generateLogId();
    const logTimestamp = timestamp || new Date().toISOString();

    const logData = {
      id,
      timestamp: logTimestamp,
      level,
      source_ip: source_ip || null,
      destination_ip: destination_ip || null,
      source_port: source_port || null,
      destination_port: destination_port || null,
      protocol: protocol || null,
      event_type,
      description,
      username: username || null,
      action: action || null,
      status: status || null,
      raw_data: raw_data || null,
      hash_sha256: null,
    };

    for (const key of ["source_port","destination_port"]) {
      if (logData[key] != null) logData[key] = Number(logData[key]);
      if (logData[key] != null && (!Number.isInteger(logData[key]) || logData[key]<0 || logData[key]>65535))
        return res.status(400).json({success:false,error:"Cổng không hợp lệ"});
    }
    const hash = computeLogHash(logData);
    logData.hash_sha256 = hash;

    const blockchainResult = await workflows.save(logData);

    await auditOps.insert({
      action: "LOG_CREATED",
      log_id: id,
      details: JSON.stringify({ hash, event_type, level, onChain: !!blockchainResult }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    res.status(201).json({
      success: true,
      message: blockchainResult
        ? "Log đã được lưu và hash ghi lên blockchain"
        : "Log đã được lưu vào DB (Blockchain hiện offline, có thể đồng bộ sau)",
      data: {
        id,
        hash_sha256: hash,
        blockchain: blockchainResult,
      },
    });
  } catch (error) {
    console.error("Lỗi tạo log:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/logs
 * Lấy danh sách log (phân trang, tìm kiếm, lọc level và trạng thái giả mạo)
 */
app.get("/api/logs", requireAuth, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const search = (req.query.search || "").trim();
    const level = (req.query.level || "").trim();
    const tampered = (req.query.tampered || "").trim();

    const { logs, total } = await queryLogs({ search, level, tampered, limit, offset });

    res.json({
      success: true,
      data: {
        logs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/logs/stats
 * Lấy thống kê tổng quan
 */
app.get("/api/logs/stats", requireAuth, async (req, res) => {
  try {
    const stats = await logOps.getStats();
    const recentByLevel = await logOps.getRecentByLevel();
    res.json({ success: true, data: { stats, recentByLevel } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/logs/seed
 * Tạo dữ liệu log mẫu để demo (chỉ ADMIN)
 */
app.post("/api/logs/seed", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const { results, count } = await seedSampleLogs({
      performedBy: `${req.user.username} (${req.user.role})`,
      markOneTampered: false,
    });

    res.json({
      success: true,
      message: `Đã tạo ${count} log mẫu`,
      data: results,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/logs/sync-blockchain
 * Đồng bộ các log off-chain lên Blockchain (chỉ ADMIN)
 */
app.post("/api/logs/sync-blockchain", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const result = await syncPendingLogsToBlockchain(
      `${req.user.username} (${req.user.role})`
    );
    if (result.syncedCount) integrity.startScan("sync");
    res.json({
      success: true,
      message: `Đã đồng bộ ${result.syncedCount}/${result.totalPending} log lên Blockchain`,
      data: result,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/logs/:id
 * Lấy chi tiết một log
 */
app.get("/api/logs/:id", requireAuth, async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) {
      return res.status(404).json({ success: false, error: "Không tìm thấy log" });
    }
    const verifyHistory = await verifyOps.getByLogId(req.params.id);
    res.json({ success: true, data: { log, verifyHistory } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/logs/:id/verify
 * Kiểm tra tính toàn vẹn của log (tất cả vai trò)
 */
app.post("/api/logs/:id/verify", requireAuth, async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) {
      return res.status(404).json({ success: false, error: "Không tìm thấy log" });
    }

    const result = await integrity.verify(log, req.user.username + " (" + req.user.role + ")");
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("Lỗi verify:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Demo 2 edits one anchored row. The verifier reads it back independently of the demo flags.
app.post("/api/logs/:id/demo-edit", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) return res.status(404).json({ success: false, error: "Không tìm thấy log" });
    const { revision, changes } = req.body;
    const limits = { username: 100, action: 100, level: 8, description: 2000 };
    if (!changes || Array.isArray(changes) || typeof changes !== "object" ||
        !Object.keys(changes).length || Object.entries(changes).some(([key, value]) =>
          !Object.hasOwn(limits, key) || typeof value !== "string" || !value.trim() ||
          value.length > limits[key] || value === log[key] ||
          (key === "level" && !["INFO", "WARNING", "ERROR", "CRITICAL"].includes(value)))) {
      return res.status(400).json({ success: false, error: "Hãy nhập giá trị mới hợp lệ cho trường cần sửa." });
    }
    if (revision !== log.revision || log.is_tampered || !log.blockchain_tx_hash ||
        computeLogHash(log) !== log.hash_sha256) {
      return res.status(409).json({ success: false, error: "Hãy tải lại và chọn log nguyên vẹn đã ghi lên Blockchain." });
    }
    const original = Object.fromEntries(Object.keys(limits).map(key => [key, log[key]]));
    const fields = Object.keys(changes);
    const saved = await logOps.editDemoRow(log, { ...original, ...changes }, original,
      "Demo 2 · Đã sửa " + fields.join(", "));
    if (!saved.changes) return res.status(409).json({ success: false, error: "Log vừa thay đổi. Hãy tải lại." });
    await auditOps.insert({ action: "LOG_TAMPERED", log_id: log.id,
      details: JSON.stringify({ tamperType: "demo-edit", fields }),
      performed_by: req.user.username + " (ADMIN)" });
    const result = await integrity.verify(await logOps.getById(log.id), "system (Demo 2)");
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/logs/:id/tamper
 * Mô phỏng giả mạo log trong DB (chỉ ADMIN)
 */
app.post("/api/logs/:id/tamper", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) {
      return res.status(404).json({ success: false, error: "Không tìm thấy log" });
    }

    if (log.is_tampered) {
      return res.status(400).json({
        success: false,
        error: "Log này đã bị giả mạo rồi!",
      });
    }

    const tamperType = req.body.type || "modify";
    const customDescription = req.body.description;

    let newDescription, tamperDescription;

    if (customDescription) {
      newDescription = customDescription;
      tamperDescription = "Nội dung bị thay đổi thủ công";
    } else if (tamperType === "modify") {
      newDescription = `[ĐÃ BỊ CHỈNH SỬA] ${log.description} - Kẻ tấn công đã xóa bằng chứng xâm nhập`;
      tamperDescription = "Giả mạo loại: Chỉnh sửa mô tả log";
    } else {
      newDescription = "LOG_DATA_CORRUPTED";
      tamperDescription = "Giả mạo loại: Xóa nội dung log";
    }

    let parsedRaw = {};
    try {
      parsedRaw = log.raw_data ? JSON.parse(log.raw_data) : {};
    } catch {
      parsedRaw = { raw_text: log.raw_data };
    }

    const newRawData = JSON.stringify({
      ...parsedRaw,
      TAMPERED: true,
      __backup: {
        description: log.description,
        raw_data: log.raw_data,
      },
    });

    const saved = await logOps.markTampered({
      id: log.id,
      new_description: newDescription,
      new_raw_data: newRawData,
      tamper_description: tamperDescription,
    });
    if (!saved.changes) return res.status(409).json({ success: false, error: "Log vừa thay đổi. Hãy tải lại." });

    await auditOps.insert({
      action: "LOG_TAMPERED",
      log_id: log.id,
      details: JSON.stringify({ tamperType, tamperDescription }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    res.json({
      success: true,
      message: "Đã giả mạo log thành công (chỉ trong DB, blockchain vẫn lưu hash gốc)",
      data: {
        logId: log.id,
        tamperType,
        newDescription,
        note: "Nhấn Verify để phát hiện sự giả mạo này!",
      },
    });
  } catch (error) {
    console.error("Lỗi tamper:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/logs/:id/restore
 * Khôi phục log về trạng thái gốc ban đầu (chỉ ADMIN)
 */
app.post("/api/logs/:id/restore", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) {
      return res.status(404).json({ success: false, error: "Log không tồn tại" });
    }

    if (!log.is_tampered) {
      return res.status(400).json({
        success: false,
        error: "Log này đang ở trạng thái nguyên vẹn",
      });
    }

    if (log.demo_backup) {
      const original = JSON.parse(log.demo_backup);
      if (computeLogHash({ ...log, username: original.username, action: original.action,
          level: original.level, description: original.description }) !== log.hash_sha256) {
        return res.status(409).json({ success: false, error: "Bản khôi phục không khớp hash đã lưu." });
      }
      const restored = await logOps.restoreDemoRow(log, original);
      if (!restored.changes) return res.status(409).json({ success: false, error: "Log vừa thay đổi. Hãy tải lại." });
      await auditOps.insert({ action: "LOG_RESTORED", log_id: log.id,
        details: JSON.stringify({ restored: true, demo: 2 }), performed_by: req.user.username + " (ADMIN)" });
      const result = await integrity.verify(await logOps.getById(log.id), "system (Demo 2)");
      return res.json({ success: true, data: result });
    }

    let originalDescription = log.description
      .replace(/^\[ĐÃ BỊ CHỈNH SỬA\] /, "")
      .split(" - Kẻ tấn công")[0];
    let originalRawData = log.raw_data;

    try {
      const parsed = JSON.parse(log.raw_data || "{}");
      if (parsed.__backup) {
        originalDescription = parsed.__backup.description;
        originalRawData = parsed.__backup.raw_data;
      } else if (parsed.original_description) {
        originalDescription = parsed.original_description;
        const { TAMPERED, original_description, ...rest } = parsed;
        originalRawData = Object.keys(rest).length ? JSON.stringify(rest) : null;
      }
    } catch {
      // Giữ fallback ở trên
    }

    await logOps.restore({
      id: log.id,
      original_description: originalDescription,
      original_raw_data: originalRawData,
    });

    await auditOps.insert({
      action: "LOG_RESTORED",
      log_id: log.id,
      details: JSON.stringify({ restored: true }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    res.json({ success: true, message: "Đã khôi phục log về trạng thái ban đầu" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * DELETE /api/logs/:id/simulate-delete
 * Mô phỏng xóa log (chỉ ADMIN)
 */
app.delete("/api/logs/:id/simulate-delete", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const log = await logOps.getById(req.params.id);
    if (!log) {
      return res.status(404).json({ success: false, error: "Log không tồn tại" });
    }

    if (log.event_type !== "DEMO_DELETE") return res.status(409).json({success:false,error:"Chỉ được xóa dữ liệu thử DEMO_DELETE"});
    if (!log.blockchain_tx_hash) return res.status(409).json({success:false,error:"Chỉ mô phỏng xóa log đã ghi blockchain"});
    try { await getHashFromBlockchain(log.id); }
    catch { return res.status(409).json({success:false,error:"Chưa xác nhận được ID trên blockchain"}); }
    await deleteLogSafe(req.params.id);

    await auditOps.insert({
      action: "LOG_DELETED",
      log_id: req.params.id,
      details: JSON.stringify({ deletedLog: log }),
      performed_by: `${req.user.username} (${req.user.role})`,
    });

    res.json({
      success: true,
      message: "Log đã bị XÓA khỏi database (blockchain vẫn còn hash gốc)",
      data: { logId: req.params.id },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/verify/recent
 * Lấy lịch sử verify gần đây
 */
app.get("/api/verify/recent", requireAuth, async (req, res) => {
  try {
    const history = await verifyOps.getRecent();
    res.json({ success: true, data: history });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/audit
 * Lấy audit trail
 */
app.get("/api/audit", requireAuth, async (req, res) => {
  try {
    const trail = await auditOps.getAll();
    res.json({ success: true, data: trail });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Frontend routes
app.use("/api", (err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(err.message);
  res.status(err.status || 500).json({ success:false, error:err.status === 413 ? "Nội dung quá lớn" : "Không thể xử lý yêu cầu" });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/index.html"));
});

app.get("/login", (req, res) => {
  if (app.locals.onlineDemo && !req.query.source) return res.redirect("/login?source=deposits");
  res.sendFile(path.join(__dirname, "../frontend/login.html"));
});

app.get("/logs", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/logs.html"));
});

app.get("/audit", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/audit.html"));
});

app.get("/detail/:id", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/detail.html"));
});

// Startup

async function startServer(rpc, config) {
  console.log("BlockLog Guard - Blockchain Log Integrity System");

  await initDatabase();
  app.locals.onlineDemo = config?.onlineDemo === true;
  app.locals.temporaryDemo = config?.temporary === true;
  app.locals.demoLocked = config?.demoLocked === true;
  if (!app.locals.demoLocked) await ensureDefaultUsers(app.locals.onlineDemo ? process.env.DEMO_ADMIN_PASSWORD : undefined);

  const blockchainConnected = await initBlockchain(rpc, config);
  if (!blockchainConnected) {
    console.warn("Chạy không có blockchain - một số tính năng bị giới hạn");
  }

  // Tự động tạo dữ liệu mẫu lần đầu nếu DB chưa có log
  const countRow = await logOps.count();
  const totalLogs = Number(countRow ? countRow.total : 0);
  if (process.env.AUTO_SEED !== "false" && totalLogs === 0) {
    console.log("Database trống -> đang tự động khởi tạo dữ liệu mẫu...");
    await seedSampleLogs({ performedBy: "auto-seed", markOneTampered: true });
  }

  integrity.schedule();
  if (!rpc && process.env.RENDER === "true" && !process.env.CONTRACT_ADDRESS) {
    require("./deposits").startDeposits(app, { shop: require("./shop").createShop() });
  }
  app.listen(PORT, rpc && !app.locals.onlineDemo ? "127.0.0.1" : "0.0.0.0", () => {
    const storage = getStorageInfo();
    console.log(`Database mode: ${storage.type}`);
    console.log(`Server đang chạy tại: http://localhost:${PORT}`);
    console.log(`Login: http://localhost:${PORT}/login`);
    console.log(`Dashboard: http://localhost:${PORT}/`);

    const syncExisting = () => {
      syncPendingLogsToBlockchain("auto-sync").then(() => integrity.startScan("startup")).catch((err) => {
        console.warn("Lỗi tự động đồng bộ Blockchain:", err.message);
      });
    };

    if (blockchainConnected) {
      syncExisting();
    } else {
      let connecting = false;
      const retryTimer = setInterval(async () => {
        if (connecting) return;
        connecting = true;
        const ok = await initBlockchain(rpc, config);
        connecting = false;
        if (ok) {
          clearInterval(retryTimer);
          console.log("Đã kết nối lại Blockchain, tiến hành đồng bộ log lên Smart Contract...");
          syncExisting();
        }
      }, 5000);
    }
  });
}

module.exports = app;
module.exports.startServer = startServer;
if (require.main === module) startServer().catch((err) => {
  console.error("Không thể khởi động server:", err);
  process.exit(1);
});
