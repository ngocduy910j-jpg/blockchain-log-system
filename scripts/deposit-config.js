const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline/promises');

module.exports = async function configure() {
  const filename = path.resolve(__dirname, '../.env.napthe.local');
  if (process.env.BLOCKLOG_SOURCE_URL && process.env.BLOCKLOG_SHARED_KEY) {
    return { url: process.env.BLOCKLOG_SOURCE_URL, key: process.env.BLOCKLOG_SHARED_KEY };
  }
  if (!fs.existsSync(filename)) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const address = (await ask.question('URL thư mục website thử nghiệm (https://...): ')).trim();
      const url = new URL(address.endsWith('/') ? address : address + '/');
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
        throw new Error('Cần URL HTTPS của thư mục, không gồm tham số.');
      const uid = (await ask.question('ID số của tài khoản thử nghiệm trên website nạp thẻ: ')).trim();
      if (!/^[1-9]\d*$/.test(uid)) throw new Error('ID không hợp lệ.');
      const endpoint = new URL('blocklog-deposit.php', url);
      fs.writeFileSync(
        filename,
        'BLOCKLOG_SOURCE_URL=' +
          endpoint.href +
          '\nBLOCKLOG_TEST_USER_ID=' +
          uid +
          '\nBLOCKLOG_SHARED_KEY=' +
          randomBytes(32).toString('hex') +
          '\n',
        { flag: 'wx', mode: 0o600 },
      );
    } finally {
      ask.close();
    }
  }
  const data = Object.fromEntries(
    fs
      .readFileSync(filename, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split('=')),
  );
  console.log(
    'Chép hai dòng BLOCKLOG_TEST_USER_ID và BLOCKLOG_SHARED_KEY từ .env.napthe.local vào .env của website thử nghiệm. Không chia sẻ khóa.',
  );
  return { url: data.BLOCKLOG_SOURCE_URL, key: data.BLOCKLOG_SHARED_KEY };
};
