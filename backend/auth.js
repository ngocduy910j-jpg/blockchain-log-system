const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/**
 * Load file .env (nếu có) vào process.env mà không cần thư viện ngoài
 */
function loadEnvFile() {
  const envPath = path.join(__dirname, "../.env");
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const JWT_SECRET =
  process.env.JWT_SECRET || "blocklog-guard-dev-secret-change-in-production";
const TOKEN_TTL_SECONDS = (parseInt(process.env.TOKEN_TTL_HOURS, 10) || 24) * 3600;

/**
 * Hash mật khẩu bằng crypto.scryptSync kèm salt ngẫu nhiên 16 byte
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

/**
 * Kiểm tra mật khẩu khớp với hash đã lưu (constant-time)
 */
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(base64, "base64").toString("utf8");
}

/**
 * Tạo HMAC-SHA256 JWT token
 */
function signToken(payload) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    })
  );
  const data = `${header}.${body}`;
  const signature = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(data)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${data}.${signature}`;
}

/**
 * Xác thực JWT token
 */
function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(data)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(body));
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Middleware tạo bởi userOps lookup để xác thực request
 */
function createAuthMiddleware(userOps, options = {}) {
  const { onForbidden } = options;

  async function requireAuth(req, res, next) {
    try {
      const authHeader = req.headers.authorization || "";
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      const token = match ? match[1].trim() : req.headers["x-auth-token"];

      if (!token) {
        return res.status(401).json({
          success: false,
          error: "Vui lòng đăng nhập để truy cập hệ thống",
        });
      }

      const payload = verifyToken(token);
      if (!payload || !payload.sub) {
        return res.status(401).json({
          success: false,
          error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn",
        });
      }

      const user = await userOps.getById(payload.sub);
      if (!user || !user.is_active) {
        return res.status(401).json({
          success: false,
          error: "Tài khoản không tồn tại hoặc đã bị vô hiệu hóa",
        });
      }

      req.user = {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
      };
      next();
    } catch (err) {
      res.status(500).json({ success: false, error: "Lỗi xác thực: " + err.message });
    }
  }

  function requireRole(...allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: "Chưa xác thực người dùng",
        });
      }
      if (!allowedRoles.includes(req.user.role)) {
        if (typeof onForbidden === "function") {
          Promise.resolve(onForbidden(req, allowedRoles)).catch(() => {});
        }
        return res.status(403).json({
          success: false,
          error: `Không có quyền thực hiện thao tác này (Yêu cầu vai trò: ${allowedRoles.join(" hoặc ")})`,
        });
      }
      next();
    };
  }

  return { requireAuth, requireRole };
}

module.exports = {
  loadEnvFile,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  createAuthMiddleware,
};
