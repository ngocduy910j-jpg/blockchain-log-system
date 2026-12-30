const { expect } = require("chai");
const { ethers } = require("hardhat");
const Excel = require("exceljs");
const { parseLogs } = require("../backend/importLogs");

describe("BlockLog API + SQLite + Hardhat", function () {
  this.timeout(30000);
  let server, url, token, db, chain;
  async function api(path, body, method = body ? "POST" : "GET", expected = 200) {
    const res = await fetch(url + path, { method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body) });
    const result = await res.json();
    expect(res.status, JSON.stringify(result.error)).to.equal(expected);
    return result.data;
  }

  before(async () => {
    Object.assign(process.env, { DB_PATH: ":memory:", TURSO_DATABASE_URL: "", PRIVATE_KEY: "", VERIFY_INTERVAL_MINUTES:"1" });
    db = require("../backend/database");
    chain = require("../backend/blockchain");
    // Simulate a database created before verification sources were recorded.
    await db.dbExecScript(`CREATE TABLE verify_history (
      id INTEGER PRIMARY KEY, log_id TEXT, verified_at TEXT DEFAULT CURRENT_TIMESTAMP,
      is_intact INTEGER NOT NULL, db_hash TEXT, blockchain_hash TEXT, verified_by TEXT);
      INSERT INTO verify_history(log_id,is_intact) VALUES ('OLD',1);`);
    await db.initDatabase();
    await db.ensureDefaultUsers();
    server = require("../backend/server").listen(0,"127.0.0.1");
    await new Promise(resolve => server.once("listening",resolve));
    url = "http://127.0.0.1:" + server.address().port + "/api";
    token = (await api("/auth/login",{username:"admin",password:"admin123"})).token;
  });
  after(() => server?.close());

  it("Giữ lịch sử cũ và đánh dấu kết quả chưa rõ nguồn", async () => {
    expect((await db.verifyOps.getByLogId("OLD"))[0]).to.include({integrity:"legacy",is_intact:1});
  });

  it("Phục vụ biểu đồ tại chỗ và yêu cầu đăng nhập để xuất báo cáo", async () => {
    expect((await fetch(url.replace("/api","/vendor/chart.js"))).status).to.equal(200);
    expect((await fetch(url+"/report")).status).to.equal(401);
  });

  it("Không dùng hash DB làm bằng chứng khi offline", async () => {
    const id = (await api("/logs")).logs[0].id;
    const result = await api("/logs/"+id+"/verify",{});
    expect(result).to.include({integrity:"unavailable",isIntact:null,blockchainHash:null,dbIntact:true});
    expect((await api("/logs/"+id)).verifyHistory[0].integrity).to.equal("unavailable");
  });

  it("Đọc CSV, JSON, access log, SSH và từ chối tệp sai trước khi ghi", async () => {
    expect(parseLogs({name:"a.csv",content:'level,message\nINFO,"x, y"'} )[0].description).to.equal("x, y");
    expect(parseLogs({name:"a.json",content:'{"message":"ok","source_port":"443"}'})[0].source_port).to.equal(443);
    expect(parseLogs({name:"a.txt",content:'192.0.2.1 - - [10/Oct/2026:13:55:36 +0700] "GET / HTTP/1.1" 404 1'})[0].level).to.equal("WARNING");
    expect(parseLogs({name:"a.log",content:"sshd[5]: Failed password for test from 192.0.2.1 port 22"})[0].username).to.equal("test");
    const count = await db.logOps.count();
    await api("/logs/import",{name:"a.json",content:'[{"description":"ok"},{}]'},"POST",400);
    expect(await db.logOps.count()).to.deep.equal(count);
    expect(()=>parseLogs({name:"a.txt",content:"abc\n".repeat(501)})).to.throw();
  });

  it("Xác minh thật, mô phỏng, khôi phục, sửa trực tiếp và đối soát xóa", async () => {
    const contract = await ethers.deployContract("LogIntegrity");
    await contract.waitForDeployment();
    expect(await chain.initBlockchain(ethers.provider,{contractAddress:await contract.getAddress(),abi:contract.interface})).to.equal(true);
    const result = await api("/logs/import",{name:"a.csv",content:"description,event_type\nfirst,DEMO_DELETE\nsecond,TEST_B"});
    expect(result).to.include({count:2,onChain:2});
    const id = (await api("/logs?search=DEMO_DELETE")).logs[0].id;
    const path = "/logs/"+id;
    expect((await api(path+"/verify",{})).integrity).to.equal("verified");
    const before = (await api(path)).log;
    const changes = { username:"ctv02", action:"view", level:"CRITICAL", description:"Chỉ xem đơn" };
    if (before.level === changes.level) changes.level = "INFO";
    await api(path+"/demo-edit",{revision:before.revision,changes:{hash_sha256:"fake"}},"POST",400);
    await api(path+"/demo-edit",{revision:before.revision,changes:{}},"POST",400);
    const edited = await api(path+"/demo-edit",{revision:before.revision,changes});
    expect(edited).to.include({integrity:"tampered",dbIntact:false,blockchainHash:before.hash_sha256});
    const afterEdit = (await api(path)).log;
    expect(afterEdit).to.include({...changes,raw_data:before.raw_data,hash_sha256:before.hash_sha256,integrity:"tampered"});
    expect((await api(path+"/restore",{})).integrity).to.equal("verified");
    expect((await api(path)).log).to.include({username:before.username,action:before.action,
      level:before.level,description:before.description,demo_backup:null,integrity:"verified"});
    await api(path+"/demo-edit",{revision:before.revision,changes},"POST",409);
    await api(path+"/tamper",{type:"modify"});
    expect((await api(path)).log.integrity).to.equal("pending");
    expect((await api(path+"/verify",{})).integrity).to.equal("tampered");
    await api(path+"/restore",{});
    expect((await api(path+"/verify",{})).integrity).to.equal("verified");
    await db.dbRun("UPDATE security_logs SET description='changed' WHERE id=?", [id]);
    expect((await api(path)).log.integrity).to.equal("pending");
    expect((await api(path+"/verify",{})).integrity).to.equal("tampered");
    expect((await api("/logs/stats")).stats.tampered).to.equal(1);
    expect((await api("/logs?tampered=tampered")).logs[0].is_tampered).to.equal(0);
    const normal = (await api("/logs?search=TEST_B")).logs[0];
    await api("/logs/"+normal.id+"/simulate-delete",undefined,"DELETE",409);
    await api(path+"/simulate-delete",undefined,"DELETE");
    await api("/scan",{},"POST",202);
    let job;
    do {
      await new Promise(resolve=>setTimeout(resolve,20));
      job = (await api("/scan")).job;
    } while(job.running);
    expect(job.missing).to.deep.equal([id]);
    expect(job.verified).to.equal(1);
    expect(job.unavailable).to.equal(1);
  });

  it("Xuất báo cáo Excel và dữ liệu in, kiểm tra phân quyền",async () => {
    const report = await api("/report");
    const response = await fetch(url+"/report?format=xlsx",{headers:{Authorization:"Bearer "+token}});
    const book = new Excel.Workbook();
    await book.xlsx.load(Buffer.from(await response.arrayBuffer()));
    expect(book.worksheets[1].rowCount).to.equal(report.rows.length+1);
    const admin = token;
    token = (await api("/auth/login",{username:"auditor",password:"auditor123"})).token;
    await api("/logs/import",{name:"sample.txt",content:"test"},"POST",403);
    await api("/logs/example/demo-edit",{revision:0,changes:{action:"view"}},"POST",403);
    token = admin;
  });

  it("Quét hơn 100 log, không chạy trùng và không kết luận xóa khi mất RPC", async () => {
    for (const log of parseLogs({name:"logs.txt",content:"line\n".repeat(105)})) await db.logOps.insert(log);
    const service = require("../backend/integrity");
    const original = chain.getIds;
    chain.getIds = async () => { throw new Error("offline"); };
    try {
      const job = service.startScan("system");
      expect(service.startScan("manual")).to.equal(job);
      while (job.running) await new Promise(resolve=>setTimeout(resolve,25));
      expect(job.done).to.equal((await db.logOps.count()).total);
      expect(job.done).to.be.greaterThan(100);
      expect(job.errors).to.equal(0);
      expect(job.missing).to.equal(null);
    } finally { chain.getIds = original; }
  });

  it("Cảnh báo khi đổi hợp đồng và không tự ghi lại bằng chứng cũ", async () => {
    const contract = await ethers.deployContract("LogIntegrity");
    await contract.waitForDeployment();
    await chain.initBlockchain(ethers.provider,{contractAddress:await contract.getAddress(),abi:contract.interface});
    const job = require("../backend/integrity").startScan("test");
    while (job.running) await new Promise(resolve=>setTimeout(resolve,25));
    expect(job.lostAnchors).to.be.greaterThan(0);
    expect(job.verified).to.equal(0);
    expect(job.missing).to.deep.equal([]);
    expect(await contract.getTotalLogs()).to.equal(0);
  });
});
