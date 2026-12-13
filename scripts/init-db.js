const fs = require("fs");
const path = require("path");
const { db, DB_PATH, ensureDefaultUsers } = require("../backend/database");

function main() {
  console.log("🗄️  Đang khởi tạo cấu trúc cơ sở dữ liệu...");
  const schemaPath = path.join(__dirname, "../database/schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  db.exec(schemaSql);

  ensureDefaultUsers();

  console.log("✅ Khởi tạo schema & tài khoản mặc định thành công!");
  console.log("📁 Database file:", DB_PATH);
}

main();
