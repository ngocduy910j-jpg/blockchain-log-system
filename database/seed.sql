-- ============================================================================
-- BlockLog Guard - Sample Seed Data (SQLite)
-- Dữ liệu mẫu phục vụ kiểm tra và đánh giá nghiệp vụ
-- Lưu ý: Tài khoản người dùng (mã hóa scrypt) và hash SHA-256 chuẩn của log
-- được khởi tạo đầy đủ thông qua lệnh: npm run db:seed (hoặc tự động khi chạy server)
-- ============================================================================

INSERT OR IGNORE INTO security_logs (
  id, timestamp, level, source_ip, destination_ip,
  source_port, destination_port, protocol, event_type,
  description, username, action, status, raw_data, is_tampered
) VALUES
(
  'LOG-SEED-0001',
  datetime('now', '-2 days', 'localtime'),
  'CRITICAL',
  '45.155.205.233',
  '192.168.1.10',
  54120,
  22,
  'TCP',
  'BRUTE_FORCE',
  'Phát hiện tấn công Brute Force vào SSH - 523 lần thử trong 60 giây',
  'root',
  'LOGIN_ATTEMPT',
  'BLOCKED',
  '{"source":"ids-sensor-01","attempts":523,"window_sec":60}',
  0
),
(
  'LOG-SEED-0002',
  datetime('now', '-1 days', '-6 hours', 'localtime'),
  'CRITICAL',
  '103.21.244.12',
  '192.168.1.20',
  49812,
  443,
  'HTTPS',
  'SQL_INJECTION',
  'SQL Injection phát hiện trong request tới /api/users - Payload: '' OR 1=1--',
  'anonymous',
  'HTTP_REQUEST',
  'BLOCKED',
  '{"waf_rule":"SQLI-942100","uri":"/api/users"}',
  0
),
(
  'LOG-SEED-0003',
  datetime('now', '-1 days', 'localtime'),
  'ERROR',
  '185.220.101.44',
  '192.168.1.20',
  38210,
  80,
  'HTTP',
  'UNAUTHORIZED_ACCESS',
  'Truy cập trái phép vào thư mục /admin - HTTP 403',
  'guest',
  'HTTP_GET',
  'FAILED',
  '{"http_status":403,"path":"/admin"}',
  0
),
(
  'LOG-SEED-0004',
  datetime('now', '-12 hours', 'localtime'),
  'WARNING',
  '92.118.39.22',
  '192.168.1.5',
  51204,
  8443,
  'HTTPS',
  'SUSPICIOUS_LOGIN',
  'Đăng nhập từ địa điểm bất thường - IP: 92.118.39.22',
  'admin',
  'LOGIN',
  'SUCCESS',
  '{"geo":"RU","mfa":"verified"}',
  0
),
(
  'LOG-SEED-0005',
  datetime('now', '-4 hours', 'localtime'),
  'INFO',
  '10.0.0.10',
  '192.168.1.5',
  44210,
  443,
  'HTTPS',
  'USER_LOGIN',
  'Đăng nhập thành công vào hệ thống quản trị',
  'tran.thi.b',
  'LOGIN',
  'SUCCESS',
  '{"session_id":"sess_demo_005"}',
  0
);

INSERT INTO audit_trail (action, log_id, details, performed_by)
SELECT 'DB_SEED_SQL', NULL, '{"note":"Seed sample logs via SQL script"}', 'system'
WHERE NOT EXISTS (
  SELECT 1 FROM audit_trail WHERE action = 'DB_SEED_SQL'
);
