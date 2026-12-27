const { parse } = require("csv-parse/sync");
const { generateLogId, computeLogHash } = require("./utils");

function parseLine(line) {
  const access = line.match(/^(\S+) \S+ \S+ \[([^\]]+)\] "([^"]*)" (\d{3})/);
  if (access) {
    const [, source_ip, time, description, status] = access;
    return { source_ip, description, timestamp: time.replace(/^(\d+)\/(\w+)\/(\d+):/, "$1 $2 $3 "),
      event_type: "HTTP_" + status, protocol: "HTTP",
      level: status >= 500 ? "ERROR" : status >= 400 ? "WARNING" : "INFO" };
  }
  const ssh = line.match(/sshd.*?(Failed|Accepted) \S+ for (?:invalid user )?(\S+) from (\S+)/);
  if (ssh) return { description: line, event_type: "SSH_LOGIN", username: ssh[2], source_ip: ssh[3],
    level: ssh[1] === "Failed" ? "WARNING" : "INFO", status: ssh[1] === "Failed" ? "FAILED" : "SUCCESS" };
  return { description: line, event_type: "TEXT_LOG" };
}

function normalize(row, index) {
  const fail = msg => { throw new Error("Bản ghi " + (index + 1) + ": " + msg); };
  if (!row || typeof row !== "object" || Array.isArray(row)) fail("cần đối tượng JSON");
  const fields = Object.fromEntries(Object.entries(row).map(([k,v]) => [k.trim().toLowerCase(), v]));
  const field = (name, fallback = null) => {
    const value = fields[name];
    if (value == null || value === "") return fallback;
    if (typeof value !== "string" && typeof value !== "number") fail(name + " không hợp lệ");
    return String(value).trim() || fallback;
  };
  const port = name => {
    const value = field(name);
    if (!value) return null;
    if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) fail(name + " không hợp lệ");
    return Number(value);
  };
  const time = new Date(field("timestamp") || field("timecreated") || Date.now());
  if (!Number.isFinite(time.getTime())) fail("thời gian không hợp lệ");
  const log = {
    id: generateLogId(), timestamp: time.toISOString(),
    level: (field("level") || field("leveldisplayname","INFO")).toUpperCase().replace(/^INFORMATION$/, "INFO"),
    event_type: field("event_type") || field("eventid") || field("id","FILE_LOG"),
    description: field("description") || field("message"),
    source_ip: field("source_ip"), destination_ip: field("destination_ip"),
    source_port: port("source_port"), destination_port: port("destination_port"),
    username: field("username"), action: field("action"), protocol: field("protocol"),
    status: field("status")?.toUpperCase() || null, raw_data: JSON.stringify(row)
  };
  if (!log.description) fail("thiếu description hoặc message");
  if (!["INFO","WARNING","ERROR","CRITICAL"].includes(log.level)) fail("level không hợp lệ");
  if (log.status && !["SUCCESS","FAILED","BLOCKED","ALLOWED"].includes(log.status)) fail("status không hợp lệ");
  if (log.raw_data.length > 32768 || log.event_type.length > 128) fail("vượt giới hạn kích thước");
  log.hash_sha256 = computeLogHash(log);
  return log;
}

function parseLogs({ name, content }) {
  if (typeof content !== "string" || Buffer.byteLength(content) > 1048576 || content.includes("\0"))
    throw new Error("Cần tệp UTF-8 tối đa 1 MiB");
  const text = content.replace(/^\uFEFF/, "");
  let rows;
  if (/\.csv$/i.test(name)) {
    rows = parse(text, { columns: true, skip_empty_lines: true, trim: true, to: 501 });
  } else if (/\.json$/i.test(name)) {
    const parsed = JSON.parse(text);
    rows = Array.isArray(parsed) ? parsed : [parsed];
  } else if (/\.(txt|log|jsonl)$/i.test(name)) {
    rows = text.split(/\r?\n/).filter(s => s.trim()).slice(0,501)
      .map(line => /\.jsonl$/i.test(name) ? JSON.parse(line) : { ...parseLine(line), original: line });
  } else throw new Error("Định dạng tệp không được hỗ trợ");
  if (!rows.length || rows.length > 500) throw new Error("Mỗi tệp cần từ 1 đến 500 bản ghi");
  return rows.map(normalize);
}

module.exports = { parseLogs };
