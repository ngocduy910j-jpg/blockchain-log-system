const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  console.log("🚀 Bắt đầu deploy Smart Contract LogIntegrity...");

  const [deployer] = await hre.ethers.getSigners();
  console.log(`📌 Deploying với account: ${deployer.address}`);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`💰 Balance: ${hre.ethers.formatEther(balance)} ETH`);

  // Deploy contract
  const LogIntegrity = await hre.ethers.getContractFactory("LogIntegrity");
  const logIntegrity = await LogIntegrity.deploy();
  await logIntegrity.waitForDeployment();

  const contractAddress = await logIntegrity.getAddress();
  console.log(`✅ LogIntegrity deployed tại: ${contractAddress}`);

  // Lưu thông tin contract vào file config
  const deploymentInfo = {
    contractAddress: contractAddress,
    network: hre.network.name,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    abi: JSON.parse(
      fs.readFileSync(
        path.join(__dirname, "../artifacts/contracts/LogIntegrity.sol/LogIntegrity.json"),
        "utf8"
      )
    ).abi,
  };

  // Lưu vào backend/config/deployment.json
  const configDir = path.join(__dirname, "../backend/config");
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  fs.writeFileSync(
    path.join(configDir, "deployment.json"),
    JSON.stringify(deploymentInfo, null, 2)
  );

  console.log("📄 Đã lưu thông tin deployment vào backend/config/deployment.json");
  console.log("\n============================================");
  console.log("✅ DEPLOY THÀNH CÔNG!");
  console.log(`📌 Contract Address: ${contractAddress}`);
  console.log("============================================\n");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌ Deploy thất bại:", error);
    process.exit(1);
  });
