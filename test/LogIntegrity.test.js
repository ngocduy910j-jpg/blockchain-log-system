const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LogIntegrity Smart Contract", function () {
  let LogIntegrity;
  let contract;
  let owner;
  let otherAccount;

  const sampleLogId = "LOG-TEST-001";
  const sampleHash = ethers.keccak256(ethers.toUtf8Bytes("sample-security-log-content"));
  const tamperedHash = ethers.keccak256(ethers.toUtf8Bytes("tampered-security-log-content"));

  beforeEach(async function () {
    [owner, otherAccount] = await ethers.getSigners();
    LogIntegrity = await ethers.getContractFactory("LogIntegrity");
    contract = await LogIntegrity.deploy();
    await contract.waitForDeployment();
  });

  it("Khởi tạo contract với owner chính xác và totalLogs = 0", async function () {
    expect(await contract.owner()).to.equal(owner.address);
    expect(await contract.getTotalLogs()).to.equal(0);
  });

  it("Lưu hash log mới và truy xuất lại chính xác", async function () {
    await expect(contract.storeLogHash(sampleLogId, sampleHash))
      .to.emit(contract, "LogHashStored");

    expect(await contract.getTotalLogs()).to.equal(1);
    expect(await contract.isLogRecorded(sampleLogId)).to.equal(true);

    const [storedHash, timestamp, recorder] = await contract.getLogHash(sampleLogId);
    expect(storedHash).to.equal(sampleHash);
    expect(timestamp).to.be.gt(0);
    expect(recorder).to.equal(owner.address);
  });

  it("Không cho phép lưu logId rỗng hoặc logId trùng lặp", async function () {
    await expect(contract.storeLogHash("", sampleHash)).to.be.revertedWith(
      "Log ID khong duoc de trong"
    );

    await contract.storeLogHash(sampleLogId, sampleHash);
    await expect(contract.storeLogHash(sampleLogId, sampleHash)).to.be.revertedWith(
      "Log ID nay da ton tai tren Blockchain"
    );
  });

  it("Verify trả về true khi nguyên vẹn và false khi bị giả mạo", async function () {
    await contract.connect(otherAccount).storeLogHash(sampleLogId, sampleHash);

    const okResult = await contract.verifyLogIntegrity.staticCall(sampleLogId, sampleHash);
    expect(okResult).to.equal(true);

    const failResult = await contract.verifyLogIntegrity.staticCall(sampleLogId, tamperedHash);
    expect(failResult).to.equal(false);

    await expect(contract.verifyLogIntegrity(sampleLogId, tamperedHash))
      .to.emit(contract, "LogVerified");
  });

  it("Trả về danh sách logId và thông tin đầy đủ qua getAllLogIds / getLogRecord", async function () {
    await contract.storeLogHash("LOG-1", sampleHash);
    await contract.storeLogHash("LOG-2", tamperedHash);

    const ids = await contract.getAllLogIds();
    expect(ids).to.deep.equal(["LOG-1", "LOG-2"]);

    const record = await contract.getLogRecord("LOG-2");
    expect(record[0]).to.equal("LOG-2");
    expect(record[1]).to.equal(tamperedHash);
    expect(record[4]).to.equal(true);
  });
});
