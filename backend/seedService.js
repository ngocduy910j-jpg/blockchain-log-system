const { logOps, verifyOps, auditOps } = require("./database");
const { storeHashOnBlockchain, isLogOnBlockchain } = require("./blockchain");
const { computeLogHash, generateSampleLogs } = require("./utils");

/**
 * Tạo dữ liệu log mẫu và ghi hash lên Blockchain (nếu đang kết nối)
 */
async function seedSampleLogs({ performedBy = "system", markOneTampered = false } = {}) {
  const sampleLogs = generateSampleLogs();
  const results = [];
  const insertedLogs = [];

  for (const logData of sampleLogs) {
    try {
      await logOps.insert(logData);
      insertedLogs.push(logData);

      let blockchainResult = null;
      try {
        blockchainResult = await storeHashOnBlockchain(logData.id, logData.hash_sha256);
        await logOps.updateBlockchain({
          id: logData.id,
          blockchain_tx_hash: blockchainResult.txHash,
          blockchain_block_number: blockchainResult.blockNumber,
          blockchain_timestamp: blockchainResult.timestamp,
        });
      } catch (bcErr) {
        console.warn(`Không ghi được blockchain cho ${logData.id}:`, bcErr.message);
      }

      results.push({ id: logData.id, status: "ok", blockchain: !!blockchainResult });
    } catch (err) {
      results.push({ id: logData.id, status: "error", error: err.message });
    }
  }

  // Nếu khởi tạo demo ban đầu, mô phỏng sẵn 1 log bị giả mạo & 1 lần verify để giảng viên kiểm tra ngay
  if (markOneTampered && insertedLogs.length >= 3) {
    const cleanLog = insertedLogs[0];
    await verifyOps.insert({
      log_id: cleanLog.id,
      is_intact: 1,
      db_hash: cleanLog.hash_sha256,
      blockchain_hash: cleanLog.hash_sha256,
      verified_by: performedBy,
    });

    const targetLog = insertedLogs[2];
    let parsedRaw = {};
    try {
      parsedRaw = targetLog.raw_data ? JSON.parse(targetLog.raw_data) : {};
    } catch {
      parsedRaw = {};
    }
    const tamperedDesc = `[ĐÃ BỊ CHỈNH SỬA] ${targetLog.description} - Kẻ tấn công đã xóa bằng chứng xâm nhập`;
    const tamperedRaw = JSON.stringify({
      ...parsedRaw,
      TAMPERED: true,
      __backup: {
        description: targetLog.description,
        raw_data: targetLog.raw_data,
      },
    });

    await logOps.markTampered({
      id: targetLog.id,
      new_description: tamperedDesc,
      new_raw_data: tamperedRaw,
      tamper_description: "Dữ liệu mẫu mô phỏng giả mạo log trong DB",
    });

    const tamperedRecord = await logOps.getById(targetLog.id);
    const tamperedCurrentHash = computeLogHash(tamperedRecord);
    await verifyOps.insert({
      log_id: targetLog.id,
      is_intact: 0,
      db_hash: tamperedCurrentHash,
      blockchain_hash: targetLog.hash_sha256,
      verified_by: performedBy,
    });
  }

  const okCount = results.filter((r) => r.status === "ok").length;
  await auditOps.insert({
    action: "LOGS_SEEDED",
    log_id: null,
    details: JSON.stringify({ count: okCount, markOneTampered }),
    performed_by: performedBy,
  });

  return { results, count: okCount };
}

/**
 * Đồng bộ các log chưa có trên mạng Blockchain hiện tại lên Smart Contract
 */
async function syncPendingLogsToBlockchain(performedBy = "system") {
  const allLogs = await logOps.getAll({ limit: 500, offset: 0 });
  const synced = [];
  const failed = [];
  let checkedMissing = 0;

  for (const log of allLogs) {
    if (!log.hash_sha256) continue;
    try {
      const alreadyOnChain = await isLogOnBlockchain(log.id);
      if (alreadyOnChain && log.blockchain_tx_hash) {
        continue;
      }
      checkedMissing++;
      if (!alreadyOnChain) {
        const bcResult = await storeHashOnBlockchain(log.id, log.hash_sha256);
        await logOps.updateBlockchain({
          id: log.id,
          blockchain_tx_hash: bcResult.txHash,
          blockchain_block_number: bcResult.blockNumber,
          blockchain_timestamp: bcResult.timestamp,
        });
        synced.push(log.id);
      }
    } catch (err) {
      failed.push({ id: log.id, error: err.message });
    }
  }

  if (synced.length > 0) {
    await auditOps.insert({
      action: "BLOCKCHAIN_SYNCED",
      log_id: null,
      details: JSON.stringify({ syncedCount: synced.length, syncedIds: synced }),
      performed_by: performedBy,
    });
  }

  return { totalPending: checkedMissing, syncedCount: synced.length, failed };
}

module.exports = {
  seedSampleLogs,
  syncPendingLogsToBlockchain,
};
