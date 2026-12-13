const { initDatabase, ensureDefaultUsers, logOps } = require("../backend/database");
const { initBlockchain } = require("../backend/blockchain");
const { seedSampleLogs, syncPendingLogsToBlockchain } = require("../backend/seedService");

async function main() {
  const force = process.argv.includes("--force");

  console.log("🌱 Bắt đầu khởi tạo dữ liệu mẫu...");
  await initDatabase();
  await ensureDefaultUsers();

  const bcConnected = await initBlockchain();
  if (!bcConnected) {
    console.warn("⚠️  Blockchain chưa kết nối - dữ liệu mẫu vẫn được tạo trong DB (có thể đồng bộ lên Blockchain sau).");
  }

  const countRow = await logOps.count();
  const existingCount = Number(countRow ? countRow.total : 0);
  if (existingCount === 0 || force) {
    const res = await seedSampleLogs({
      performedBy: "seed-script",
      markOneTampered: true,
    });
    console.log(`✅ Đã tạo ${res.count} log mẫu (bao gồm 1 log giả mạo để demo Verify).`);
  } else {
    console.log(`ℹ️  Database đã có sẵn ${existingCount} log. Dùng --force để tạo thêm bộ dữ liệu mẫu.`);
    if (bcConnected) {
      const syncRes = await syncPendingLogsToBlockchain("seed-script");
      if (syncRes.syncedCount > 0) {
        console.log(`⛓️  Đã đồng bộ ${syncRes.syncedCount} log off-chain lên Blockchain.`);
      }
    }
  }

  console.log("🎉 Hoàn tất seed dữ liệu!");
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Lỗi seed dữ liệu:", err);
  process.exit(1);
});
