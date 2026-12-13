const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.join(__dirname, "..");
const NPX_CMD = process.platform === "win32" ? "npx.cmd" : "npx";

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: process.env,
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

async function waitForRpc(timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await checkRpcOnce(8545)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Hardhat RPC node did not become ready in time");
}

async function main() {
  console.log("🚀 [Render Startup] Khởi động Hardhat Blockchain Node + Deploy + Backend...");

  const artifactPath = path.join(
    ROOT_DIR,
    "artifacts/contracts/LogIntegrity.sol/LogIntegrity.json"
  );
  if (!fs.existsSync(artifactPath)) {
    console.log("🔨 Chưa có artifacts, đang compile Smart Contract...");
    await runCommand(NPX_CMD, ["hardhat", "compile"]);
  }

  // 1. Khởi chạy Hardhat local node ở nền (port 8545 nội bộ)
  const hardhatProc = spawn(
    NPX_CMD,
    ["hardhat", "node", "--hostname", "127.0.0.1", "--port", "8545"],
    {
      cwd: ROOT_DIR,
      stdio: "inherit",
      env: process.env,
      shell: process.platform === "win32",
    }
  );

  let serverProc = null;

  const shutdown = (signal) => {
    console.log(`\n🛑 Nhận tín hiệu ${signal}, đang dừng tiến trình...`);
    if (serverProc && !serverProc.killed) serverProc.kill(signal);
    if (hardhatProc && !hardhatProc.killed) hardhatProc.kill(signal);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  hardhatProc.on("exit", (code) => {
    console.warn(`⚠️ Hardhat node đã thoát với mã ${code}`);
    if (serverProc && !serverProc.killed) serverProc.kill("SIGTERM");
    process.exit(code || 1);
  });

  // 2. Đợi RPC node sẵn sàng rồi deploy contract
  await waitForRpc(30000);
  console.log("📜 Hardhat RPC đã sẵn sàng, tiến hành deploy Smart Contract...");
  await runCommand(NPX_CMD, ["hardhat", "run", "scripts/deploy.js", "--network", "localhost"]);

  // 3. Khởi động Express server trên process.env.PORT
  console.log("🌐 Đang khởi động Web Server...");
  serverProc = spawn(process.execPath, [path.join(ROOT_DIR, "backend/server.js")], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: process.env,
  });

  serverProc.on("exit", (code) => {
    if (hardhatProc && !hardhatProc.killed) hardhatProc.kill("SIGTERM");
    process.exit(code || 0);
  });
}

main().catch((err) => {
  console.error("❌ Lỗi khởi động Render:", err);
  process.exit(1);
});
