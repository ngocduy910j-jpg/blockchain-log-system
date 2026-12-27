const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { loadEnvFile } = require("./auth");

loadEnvFile();

// Load deployment config
const LOCAL_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
let deploymentConfig = null;
let contract = null;
let provider = null;
let signer = null;

/**
 * Load thông tin contract đã deploy
 */
function loadDeploymentConfig() {
  const configPath = process.env.DEPLOYMENT_PATH || path.join(__dirname, "config/deployment.json");
  if (!fs.existsSync(configPath)) {
    console.warn(
      "Chưa có deployment.json - chạy 'npm run deploy' trước."
    );
    return null;
  }
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (process.env.CONTRACT_ADDRESS) config.contractAddress = ethers.getAddress(process.env.CONTRACT_ADDRESS);
  return config;
}

/**
 * Khởi tạo kết nối Blockchain
 */
async function initBlockchain(rpc, config) {
  try {
    deploymentConfig = config || loadDeploymentConfig();
    if (!deploymentConfig) {
      return false;
    }

    // Kết nối đến Hardhat node hoặc Ganache
    const rpcUrl = process.env.BLOCKCHAIN_RPC || "http://127.0.0.1:8545";
    const request = new ethers.FetchRequest(rpcUrl);
    request.timeout = 10000;
    provider = rpc || new ethers.JsonRpcProvider(request);

    // Test kết nối
    const network = await provider.getNetwork();
    console.log(`Kết nối Blockchain thành công. Network: ${network.name}, ChainId: ${network.chainId}`);

    // Lấy signer (account đầu tiên của hardhat node)
    if (network.chainId !== 1337n && network.chainId !== 31337n && (!process.env.PRIVATE_KEY || process.env.PRIVATE_KEY === LOCAL_KEY))
      throw new Error("Mạng ngoài cần PRIVATE_KEY riêng");
    const privateKey = process.env.PRIVATE_KEY || LOCAL_KEY;
    signer = new ethers.Wallet(privateKey, provider);
    console.log(`Signer address: ${signer.address}`);

    // Khởi tạo contract instance (chỉ kết nối khi contract đã được deploy trên node)
    const code = await provider.getCode(deploymentConfig.contractAddress);
    if (!code || code === "0x") {
      console.warn(
        `Contract chưa được deploy tại ${deploymentConfig.contractAddress} trên RPC hiện tại`
      );
      provider = null;
      contract = null;
      return false;
    }

    contract = new ethers.Contract(
      deploymentConfig.contractAddress,
      deploymentConfig.abi,
      signer
    );

    console.log(`Contract address: ${deploymentConfig.contractAddress}`);
    return true;
  } catch (error) {
    provider = null;
    contract = null;
    console.error("Lỗi kết nối blockchain:", error.message);
    return false;
  }
}

/**
 * Lưu hash của log lên Blockchain
 * @param {string} logId - ID của log
 * @param {string} hashHex - Hash SHA-256 dạng hex string
 * @returns {Object} Transaction receipt
 */
let queue = Promise.resolve();
function storeHashOnBlockchain(logId, hashHex) {
  const next = queue.then(() => store(logId, hashHex));
  queue = next.catch(() => {});
  return next;
}

async function store(logId, hashHex) {
  if (!contract) {
    throw new Error("Chưa kết nối blockchain! Gọi initBlockchain() trước.");
  }

  // Chuyển hash hex string sang bytes32
  const hashBytes32 = ethers.zeroPadValue("0x" + hashHex, 32);

  console.log(`Đang ghi hash lên blockchain (${logId}): ${hashBytes32}`);

  const nonce = await provider.send("eth_getTransactionCount", [signer.address, "pending"]);
  const tx = await contract.storeLogHash(logId, hashBytes32, { nonce: Number(nonce) });
  const receipt = await tx.wait(1, 60000);

  console.log(`Ghi thành công. TX Hash: ${receipt.hash}, Block: ${receipt.blockNumber}`);

  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Lấy hash từ Blockchain
 * @param {string} logId - ID của log
 * @returns {Object} Hash và thông tin từ blockchain
 */
async function getHashFromBlockchain(logId) {
  if (!contract) {
    throw new Error("Chưa kết nối blockchain!");
  }

  const [hashValue, timestamp, recorder] = await contract.getLogHash(logId);

  return {
    hashValue: hashValue.replace("0x", "").toLowerCase(),
    timestamp: new Date(Number(timestamp) * 1000).toISOString(),
    recorder: recorder,
  };
}

/**
 * Verify tính toàn vẹn của log trên Blockchain
 * @param {string} logId - ID của log
 * @param {string} currentHashHex - Hash hiện tại tính từ nội dung log trong DB
 * @returns {boolean} true nếu nguyên vẹn
 */
async function verifyOnBlockchain(logId, currentHashHex) {
  if (!contract) {
    throw new Error("Chưa kết nối blockchain!");
  }

  // Lấy hash từ blockchain
  const blockchainData = await getHashFromBlockchain(logId);
  const blockchainHash = blockchainData.hashValue.toLowerCase();
  const currentHash = currentHashHex.toLowerCase();

  const isIntact = blockchainHash === currentHash;

  return {
    isIntact,
    blockchainHash,
    currentHash,
    blockchainTimestamp: blockchainData.timestamp,
    recorder: blockchainData.recorder,
  };
}

/**
 * Kiểm tra log đã được ghi lên blockchain chưa
 */
async function isLogOnBlockchain(logId) {
  if (!contract) return false;
  try {
    return await contract.isLogRecorded(logId);
  } catch {
    return false;
  }
}

/**
 * Lấy tổng số log trên blockchain
 */
async function getTotalLogsOnChain() {
  if (!contract) return 0;
  try {
    const total = await contract.getTotalLogs();
    return Number(total);
  } catch {
    return 0;
  }
}

/**
 * Kiểm tra trạng thái kết nối blockchain
 */
async function getBlockchainStatus() {
  try {
    if (!provider || !contract) {
      return { connected: false, message: "Chưa kết nối" };
    }
    const blockNumber = await provider.getBlockNumber();
    const network = await provider.getNetwork();
    const totalLogs = Number(await contract.getTotalLogs());
    return {
      connected: true,
      blockNumber,
      network: network.name,
      chainId: Number(network.chainId),
      contractAddress: deploymentConfig?.contractAddress,
      totalLogsOnChain: totalLogs,
    };
  } catch (error) {
    return { connected: false, message: error.message };
  }
}

module.exports = {
  getIds: async () => Array.from(await contract.getAllLogIds()),
  initBlockchain,
  storeHashOnBlockchain,
  getHashFromBlockchain,
  verifyOnBlockchain,
  isLogOnBlockchain,
  getTotalLogsOnChain,
  getBlockchainStatus,
};
