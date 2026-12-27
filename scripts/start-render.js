const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT_DIR = path.join(__dirname, "..");
const NPX_CMD = process.platform === "win32" ? "npx.cmd" : "npx";
const HARDHAT_PRIVATE_KEY =
  process.env.PRIVATE_KEY ||
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

function runCommand(cmd, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: { ...process.env, ...extraEnv },
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

function checkRpcOnce(port = 8545) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      method: "eth_blockNumber",
      params: [],
      id: 1,
    });
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
        timeout: 1500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.write(payload);
    req.end();
  });
}

async function waitForRpc(timeoutMs = 120000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await checkRpcOnce(8545)) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Hardhat RPC node did not become ready in time");
}

async function deployWithEthers(artifactPath) {
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
  const wallet = new ethers.Wallet(HARDHAT_PRIVATE_KEY, provider);

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy();
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();

  const configDir = path.join(ROOT_DIR, "backend/config");
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  const deploymentInfo = {
    contractAddress,
    network: "localhost",
    deployer: wallet.address,
    deployedAt: new Date().toISOString(),
    abi: artifact.abi,
  };

  fs.writeFileSync(
    path.join(configDir, "deployment.json"),
    JSON.stringify(deploymentInfo, null, 2)
  );

  console.log("Deployed LogIntegrity at:", contractAddress);
}

async function startBlockchainBackground(artifactPath) {
  try {
    if (!fs.existsSync(artifactPath)) {
      console.log("Chưa có artifacts, đang compile Smart Contract...");
      await runCommand(NPX_CMD, ["hardhat", "compile"], {
        HARDHAT_DISABLE_TELEMETRY_PROMPT: "true",
      });
    }

    const hardhatEnv = {
      ...process.env,
      HARDHAT_DISABLE_TELEMETRY_PROMPT: "true",
      NODE_OPTIONS: process.env.HARDHAT_NODE_OPTIONS || "--max-old-space-size=384",
    };

    const hardhatProc = spawn(
      NPX_CMD,
      ["hardhat", "node", "--hostname", "127.0.0.1", "--port", "8545"],
      {
        cwd: ROOT_DIR,
        stdio: "inherit",
        env: hardhatEnv,
        shell: process.platform === "win32",
      }
    );

    hardhatProc.on("exit", (code) => {
      console.warn(`Hardhat node đã dừng (mã ${code}); web server vẫn tiếp tục chạy.`);
    });

    await waitForRpc(120000);
    console.log("Hardhat RPC đã sẵn sàng, tiến hành deploy Smart Contract...");
    await deployWithEthers(artifactPath);
    return hardhatProc;
  } catch (bcErr) {
    console.warn("Không thể khởi động Blockchain local:", bcErr.message);
    return null;
  }
}

async function main() {
  console.log("[Startup] Khởi động Web Server và Hardhat Blockchain Node...");

  const artifactPath = path.join(
    ROOT_DIR,
    "artifacts/contracts/LogIntegrity.sol/LogIntegrity.json"
  );

  // Only the Render demo may switch stores, and only during initial setup.
  // Never use an in-memory account database with an external contract.
  if (process.env.RENDER === "true" && process.env.TURSO_DATABASE_URL?.trim() &&
      !process.env.CONTRACT_ADDRESS && process.env.ALLOW_DEMO_FALLBACK !== "false") {
    const { initDatabase } = require("../backend/database");
    try {
      await initDatabase();
    } catch (err) {
      console.warn("[Startup] Turso unavailable (%s). Starting isolated temporary demo.",
        String(err.code || err.name).replace(/[^A-Za-z0-9_]/g, "").slice(0, 48));
      const demo = spawn(process.execPath, ["scripts/demo.js", "--render-napthe", "--temporary"], {
        cwd: ROOT_DIR, stdio: "inherit",
        env: { ...process.env, TURSO_DATABASE_URL: "", TURSO_AUTH_TOKEN: "", PRIVATE_KEY: "" },
      });
      for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => demo.kill(signal));
      demo.once("exit", (code) => process.exit(code ?? 1));
      return;
    }
    // Reuse the initialized client and schema in this process.
    await require("../backend/server").startServer();
    const node = await startBlockchainBackground(artifactPath);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
      node?.kill(signal);
      process.exit(0);
    });
    return;
  }

  const serverProc = spawn(
    process.execPath,
    [path.join(ROOT_DIR, "backend/server.js")],
    {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: process.env,
    }
  );

  let hardhatProc = null;
  if (!process.env.CONTRACT_ADDRESS) startBlockchainBackground(artifactPath).then((proc) => {
    hardhatProc = proc;
  });

  const shutdown = (signal) => {
    console.log(`\nNhận tín hiệu ${signal}, đang dừng tiến trình...`);
    if (serverProc && !serverProc.killed) serverProc.kill(signal);
    if (hardhatProc && !hardhatProc.killed) hardhatProc.kill(signal);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  serverProc.on("exit", (code) => {
    if (hardhatProc && !hardhatProc.killed) hardhatProc.kill("SIGTERM");
    process.exit(code || 0);
  });
}

main().catch((err) => {
  console.error("Lỗi khởi động server:", err);
  process.exit(1);
});
