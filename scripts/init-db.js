const fs = require("fs");
const path = require("path");
const {
  initDatabase,
  dbExecScript,
  ensureDefaultUsers,
  getStorageInfo,
} = require("../backend/database");

async function main() {
  console.log("🗄️  Đang khởi tạo cấu trúc cơ sở dữ liệu...");
  await initDatabase();

  const schemaPath = path.join(__dirname, "../database/schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  await dbExecScript(schemaSql);

  await ensureDefaultUsers();

  const storage = getStorageInfo();
  console.log("✅ Khởi tạo schema & tài khoản mặc định thành công!");
  console.log(`📁 Storage (${storage.type}):`, storage.target);
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Lỗi khởi tạo database:", err);
  process.exit(1);
});
