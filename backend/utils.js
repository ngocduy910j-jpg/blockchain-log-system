const crypto = require("crypto");

/**
 * Tạo SHA-256 hash từ nội dung log
 * Đây là hàm cốt lõi để tính toán fingerprint của log
 * 
 * @param {Object} logData - Dữ liệu log
 * @returns {string} SHA-256 hash dạng hex string
 */
function computeLogHash(logData) {
  // Chọn các field quan trọng để hash (không hash các field metadata của DB)
  const fieldsToHash = {
    id: logData.id,
    timestamp: logData.timestamp,
    level: logData.level,
    source_ip: logData.source_ip || "",
    destination_ip: logData.destination_ip || "",
    source_port: logData.source_port || 0,
    destination_port: logData.destination_port || 0,
    protocol: logData.protocol || "",
    event_type: logData.event_type,
    description: logData.description,
    username: logData.username || "",
    action: logData.action || "",
    status: logData.status || "",
    raw_data: logData.raw_data || "",
  };

  // Serialize theo thứ tự key nhất định để đảm bảo tính nhất quán
  const serialized = JSON.stringify(fieldsToHash, Object.keys(fieldsToHash).sort());
  
  // Tính SHA-256
  const hash = crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
  return hash;
}

/**
 * Tạo ID ngẫu nhiên cho log
 */
function generateLogId() {
  return "LOG-" + Date.now() + "-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

/**
 * Tạo dữ liệu log mẫu để demo
 */
function generateSampleLogs() {
  const events = [
    {
      level: "CRITICAL",
      event_type: "BRUTE_FORCE",
      description: "Phát hiện tấn công Brute Force vào SSH - 523 lần thử trong 60 giây",
      source_ip: "45.155.205.233",
      destination_ip: "192.168.1.10",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 22,
      protocol: "TCP",
      username: "root",
      action: "LOGIN_ATTEMPT",
      status: "BLOCKED",
    },
    {
      level: "CRITICAL",
      event_type: "SQL_INJECTION",
      description: "SQL Injection phát hiện trong request tới /api/users - Payload: ' OR 1=1--",
      source_ip: "103.21.244.12",
      destination_ip: "192.168.1.20",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 443,
      protocol: "HTTPS",
      username: "anonymous",
      action: "HTTP_REQUEST",
      status: "BLOCKED",
    },
    {
      level: "ERROR",
      event_type: "UNAUTHORIZED_ACCESS",
      description: "Truy cập trái phép vào thư mục /admin - HTTP 403",
      source_ip: "185.220.101.44",
      destination_ip: "192.168.1.20",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 80,
      protocol: "HTTP",
      username: "guest",
      action: "HTTP_GET",
      status: "FAILED",
    },
    {
      level: "ERROR",
      event_type: "PORT_SCAN",
      description: "Quét cổng từ IP 23.128.96.0 - Phát hiện Nmap scan",
      source_ip: "23.128.96.0",
      destination_ip: "192.168.1.1",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 0,
      protocol: "TCP",
      username: "",
      action: "PORT_SCAN",
      status: "BLOCKED",
    },
    {
      level: "WARNING",
      event_type: "SUSPICIOUS_LOGIN",
      description: "Đăng nhập từ địa điểm bất thường - IP: 92.118.39.22 (Russia)",
      source_ip: "92.118.39.22",
      destination_ip: "192.168.1.5",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 8443,
      protocol: "HTTPS",
      username: "admin",
      action: "LOGIN",
      status: "SUCCESS",
    },
    {
      level: "WARNING",
      event_type: "FAILED_LOGIN",
      description: "Đăng nhập thất bại nhiều lần - Tài khoản: nguyen.van.a@company.com",
      source_ip: "10.0.0.25",
      destination_ip: "192.168.1.5",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 443,
      protocol: "HTTPS",
      username: "nguyen.van.a",
      action: "LOGIN_ATTEMPT",
      status: "FAILED",
    },
    {
      level: "INFO",
      event_type: "FIREWALL_BLOCK",
      description: "Firewall chặn kết nối từ IP trong blacklist",
      source_ip: "198.51.100.73",
      destination_ip: "192.168.1.1",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 3389,
      protocol: "TCP",
      username: "",
      action: "FIREWALL_RULE",
      status: "BLOCKED",
    },
    {
      level: "INFO",
      event_type: "USER_LOGIN",
      description: "Đăng nhập thành công vào hệ thống quản trị",
      source_ip: "10.0.0.10",
      destination_ip: "192.168.1.5",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 443,
      protocol: "HTTPS",
      username: "tran.thi.b",
      action: "LOGIN",
      status: "SUCCESS",
    },
    {
      level: "CRITICAL",
      event_type: "MALWARE_DETECTED",
      description: "Phát hiện malware Trojan.GenericKD.48541234 trong file upload",
      source_ip: "10.0.0.35",
      destination_ip: "192.168.1.20",
      source_port: Math.floor(Math.random() * 60000) + 1024,
      destination_port: 80,
      protocol: "HTTP",
      username: "user123",
      action: "FILE_UPLOAD",
      status: "BLOCKED",
    },
    {
      level: "WARNING",
      event_type: "DDoS_ATTEMPT",
      description: "Phát hiện lưu lượng DDoS bất thường - 50,000 req/s từ botnet",
      source_ip: "0.0.0.0",
      destination_ip: "192.168.1.1",
      source_port: 0,
      destination_port: 80,
      protocol: "TCP",
      username: "",
      action: "DDoS",
      status: "BLOCKED",
    },
  ];

  const now = Date.now();
  return events.map((event, index) => {
    const id = generateLogId();
    // Phân bổ log trong 6 ngày gần nhất để hiển thị đầy đủ trên biểu đồ 7 ngày
    const hoursAgo = (events.length - 1 - index) * 12 + Math.floor(Math.random() * 6);
    const timestamp = new Date(now - hoursAgo * 3600000).toISOString();
    const rawData = JSON.stringify({
      ...event,
      timestamp,
      raw_packet: crypto.randomBytes(32).toString("hex"),
    });

    const logData = {
      id,
      timestamp,
      ...event,
      raw_data: rawData,
      hash_sha256: null,
    };

    logData.hash_sha256 = computeLogHash(logData);
    return logData;
  });
}

module.exports = { computeLogHash, generateLogId, generateSampleLogs };
