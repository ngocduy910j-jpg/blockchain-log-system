const { randomBytes } = require('crypto');
const online = process.argv.includes('--render-napthe');
const temporary = online && process.argv.includes('--temporary');
const demoLocked = online && (process.env.DEMO_ADMIN_PASSWORD || '').trim().length < 12;
if (demoLocked && !temporary) {
  throw new Error('Cần đặt DEMO_ADMIN_PASSWORD ít nhất 12 ký tự trên Render.');
}
const localDeposits = online || process.argv.includes('--napthe-local');
const deposits = localDeposits || process.argv.includes('--napthe');
const windows = process.argv.includes('--windows');
if (windows && process.platform !== 'win32') throw new Error('Chế độ Windows Event Log cần máy Windows.');
Object.assign(process.env, {
  HARDHAT_NETWORK: 'hardhat',
  TURSO_DATABASE_URL: '',
  TURSO_AUTH_TOKEN: '',
  DB_PATH: ':memory:',
  PRIVATE_KEY: '',
  AUTO_SEED: windows || deposits ? 'false' : 'true',
  JWT_SECRET: randomBytes(32).toString('hex'),
  PORT: online ? process.env.PORT || '10000' : process.env.DEMO_PORT || (deposits ? '3120' : windows ? '3110' : '3100'),
  VERIFY_INTERVAL_MINUTES: '1',
  BLOCKCHAIN_RPC: 'http://127.0.0.1:8545',
});
const hre = require('hardhat');

async function demo() {
  const config = online ? { shop: require('../backend/shop').createShop() } : localDeposits
    ? await (await import('../integration/napthe/local/source.mjs')).createSource()
    : deposits
      ? await require('./deposit-config')()
      : null;
  if (!online || !(await hre.artifacts.artifactExists('LogIntegrity'))) await hre.run('compile');
  const contract = await hre.ethers.deployContract('LogIntegrity');
  await contract.waitForDeployment();
  console.log('Khi dừng, dữ liệu thử và mạng Hardhat trong RAM sẽ mất.');
  const app = require('../backend/server');
  await app.startServer(hre.ethers.provider, {
    contractAddress: await contract.getAddress(),
    abi: contract.interface,
    onlineDemo: online,
    temporary,
    demoLocked,
  });
  if (deposits) {
    require('../backend/deposits').startDeposits(app, config);
    console.log('Đối soát nạp tiền: http://127.0.0.1:' + process.env.PORT + '/deposits.html');
  }
  if (windows) {
    require('../backend/windowsEvents').startWindows(app);
    console.log('Windows Event Log: http://127.0.0.1:' + process.env.PORT + '/windows.html');
  }
}

demo().catch((err) => {
  console.error(err);
  process.exit(1);
});
