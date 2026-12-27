const { logOps, auditOps } = require("./database");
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

  // Nếu khởi tạo demo ban đầu, mô phỏng sẵn 1 log bị giả mạo để giảng viên kiểm tra ngay
  if (markOneTampered && insertedLogs.length >= 3 && results.some(r => r.id === insertedLogs[2].id && r.blockchain)) {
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
  const allLogs = await logOps.getPendingBlockchain();
  const synced = [];
  const failed = [];
  let checkedMissing = 0;

  for (const log of allLogs) {
    if (!log.hash_sha256) continue;
    try {
      if (computeLogHash(log) !== log.hash_sha256) {
        checkedMissing++;
        throw new Error("Hash nội bộ sai, không tự ghi lên blockchain");
      }
      const alreadyOnChain = await isLogOnBlockchain(log.id);
      if (alreadyOnChain) continue;
      checkedMissing++;
      const bcResult = await storeHashOnBlockchain(log.id, log.hash_sha256);
      await logOps.updateBlockchain({
        id: log.id,
        blockchain_tx_hash: bcResult.txHash,
        blockchain_block_number: bcResult.blockNumber,
        blockchain_timestamp: bcResult.timestamp,
      });
      synced.push(log.id);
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
