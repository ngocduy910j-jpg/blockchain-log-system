const { dbAll, logOps, auditOps } = require("./database");
const { storeHashOnBlockchain } = require("./blockchain");
const integrity = require("./integrity");
const { parseLogs } = require("./importLogs");

const actor = req => req.user.username + " (" + req.user.role + ")";
const route = handler => (req,res,next) => handler(req,res).catch(next);

async function save(log) {
  await logOps.insert(log);
  try {
    const proof = await storeHashOnBlockchain(log.id, log.hash_sha256);
    await logOps.updateBlockchain({ id: log.id, blockchain_tx_hash: proof.txHash,
      blockchain_block_number: proof.blockNumber, blockchain_timestamp: proof.timestamp });
    return proof;
  } catch (err) {
    console.warn("Chờ đồng bộ", log.id, err.message);
    return null;
  }
}

async function report(req,res) {
  const created = new Date().toISOString();
  const rows = await dbAll(`SELECT id, timestamp, level, event_type, integrity, checked_at,
    hash_sha256, blockchain_tx_hash FROM security_logs ORDER BY timestamp DESC`);
  const { job } = await integrity.status();
  res.set("Cache-Control", "no-store");
  await auditOps.insert({ action:"REPORT_EXPORTED", performed_by:actor(req), log_id:null,
    details: JSON.stringify({ count: rows.length, format:req.query.format || "print" }) });
  if (req.query.format !== "xlsx") return res.json({success:true, data:{created,rows,job}});
  const Excel = require("exceljs");
  const book = new Excel.Workbook();
  const summary = book.addWorksheet("Tổng quan");
  summary.columns = [{width:35},{width:55}];
  summary.addRows([["BlockLog Guard",created],["Người xuất",actor(req)],["Tổng số log",rows.length],
    ["Lần quét",job?.finished || "Chưa hoàn tất"],["ID thiếu trong DB",job?.missing?.length ?? "Chưa đối soát"]]);
  const labels = {verified:"Nguyên vẹn",tampered:"Bị sửa",pending:"Chưa kiểm tra",unavailable:"Không thể xác minh"};
  if (job?.lostAnchors) summary.addRow(["Mất ID trên hợp đồng",job.lostAnchors]);
  for (const [key,label] of Object.entries(labels))
    summary.addRow([label,rows.filter(row => row.integrity === key).length]);
  for (const id of job?.missing || []) summary.addRow(["Thiếu trong DB",id]);
  const sheet = book.addWorksheet("Chi tiết",{views:[{state:"frozen",ySplit:1}]});
  sheet.columns = ["ID","Thời điểm","Mức","Sự kiện","Kết quả","Kiểm tra lúc","SHA-256 lưu trong DB","Giao dịch"]
    .map((header,i) => ({header,width:[34,28,14,26,18,28,70,72][i]}));
  for (const r of rows) sheet.addRow([r.id,r.timestamp,r.level,r.event_type,labels[r.integrity],r.checked_at,r.hash_sha256,r.blockchain_tx_hash]);
  sheet.autoFilter = "A1:H1";
  for (const page of [sheet,summary]) page.getRow(1).font = {bold:true,color:{argb:"FF493AC1"}};
  res.attachment("BlockLog.xlsx");
  await book.xlsx.write(res);
  res.end();
}

function mount(app, auth, role) {
  app.get("/api/report",auth,route(report));
  app.get("/api/scan",auth,route(async (_,res) => res.json({success:true,data:await integrity.status()})));
  app.post("/api/scan",auth,(req,res) => res.status(202).json({success:true,data:integrity.startScan(actor(req))}));
  app.post("/api/logs/import",auth,role("ADMIN","ANALYST"),route(async (req,res) => {
    let logs;
    try { logs = parseLogs(req.body); }
    catch (e) { return res.status(400).json({success:false,error:e.message.slice(0,200)}); }
    const result = { count:0, onChain:0, failed:[] };
    for (const [index,log] of logs.entries()) {
      try {
        if (await save(log)) result.onChain++;
        result.count++;
      } catch { result.failed.push(index+1); }
    }
    await auditOps.insert({action:"LOG_IMPORT",log_id:null,performed_by:actor(req),details:JSON.stringify(result)});
    res.json({success:true,data:result});
  }));
}
module.exports = { mount, save };
