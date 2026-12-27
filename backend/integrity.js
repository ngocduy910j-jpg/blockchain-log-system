const { dbAll, dbRun, dbGet, logOps, verifyOps, auditOps } = require("./database");
const { computeLogHash } = require("./utils");
const chain = require("./blockchain");

async function verify(log, actor) {
  const dbHash = computeLogHash(log);
  const dbIntact = dbHash === log.hash_sha256;
  const result = { logId: log.id, dbHash, storedHash: log.hash_sha256, dbIntact,
    blockchainVerified: false, blockchainHash: null, isIntact: null, integrity: "unavailable" };
  try {
    const proof = await chain.verifyOnBlockchain(log.id, dbHash);
    Object.assign(result, proof, { blockchainVerified: true,
      integrity: proof.isIntact ? "verified" : "tampered",
      message: proof.isIntact ? "Nội dung khớp với blockchain." : "Nội dung khác với blockchain!" });
  } catch {
    result.message = "Không thể xác minh. Mất kết nối hoặc thiếu bản ghi trên blockchain.";
  }
  if (!dbIntact) result.message += " Cảnh báo: hash lưu trong DB khác nội dung hiện tại.";
  const updated = await dbRun(`UPDATE security_logs SET integrity=?, checked_at=?
    WHERE id=? AND revision=?`, [result.integrity, new Date().toISOString(), log.id, log.revision]);
  if (!updated.changes) throw new Error("Log vừa thay đổi, cần kiểm tra lại");
  await verifyOps.insert({ log_id: log.id, integrity: result.integrity,
    is_intact: result.isIntact === null ? -1 : Number(result.isIntact),
    db_hash: dbHash, blockchain_hash: result.blockchainHash, verified_by: actor });
  await auditOps.insert({ action: "LOG_VERIFIED", log_id: log.id, performed_by: actor,
    details: JSON.stringify({ integrity: result.integrity, dbIntact }) });
  return result;
}

const minutes = Number(process.env.VERIFY_INTERVAL_MINUTES ?? 60);
const interval = Number.isInteger(minutes) && minutes >= 1 && minutes <= 35791 ? minutes : 0;
let current = null;
async function scan(job) {
  const ids = await dbAll("SELECT id FROM security_logs ORDER BY id");
  job.total = ids.length;
  for (const { id } of ids) {
    try {
      const log = await logOps.getById(id);
      if (!log) throw new Error("Log đã bị xóa");
      const result = await verify(log, job.actor);
      job[result.integrity]++;
      if (!result.dbIntact) job.dbMismatch++;
    } catch (err) {
      job.errors++;
      console.warn(id, err.message);
    }
    job.done++;
  }
  // Re-read DB ids after the contract snapshot so concurrent insertions are not flagged.
  try {
    const idsOnChain = await chain.getIds();
    const records = await dbAll("SELECT id, blockchain_tx_hash FROM security_logs");
    const local = new Set(records.map(row => row.id));
    const recorded = new Set(idsOnChain);
    const scanned = new Set(ids.map(row => row.id));
    job.lostAnchors = records.filter(row => scanned.has(row.id) && row.blockchain_tx_hash && !recorded.has(row.id)).length;
    job.missing = idsOnChain.filter(id => !local.has(id));
  } catch {
    job.missing = null;
  }
  job.finished = new Date().toISOString();
  await auditOps.insert({ action: "INTEGRITY_SCAN", log_id: null, performed_by: job.actor,
    details: JSON.stringify(job) });
  await dbRun("INSERT OR REPLACE INTO scan_result VALUES (1,?)", [JSON.stringify({...job,running:false})]);
}

function startScan(actor) {
  if (current?.running) return current;
  current = { actor, running: true, started: new Date().toISOString(), done: 0, total: 0,
    verified: 0, tampered: 0, unavailable: 0, errors: 0, dbMismatch: 0, missing: null };
  scan(current).catch(err => {
    current.error = "Không hoàn thành kiểm tra";
    console.error(err);
  }).finally(() => { current.running = false; });
  return current;
}

async function status() {
  return { interval, job: current || JSON.parse((await dbGet("SELECT result FROM scan_result WHERE id=1"))?.result || "null") };
}

function schedule() {
  if (interval) setInterval(() => startScan("system"), interval * 60000).unref();
}

module.exports = { verify, startScan, status, schedule };
