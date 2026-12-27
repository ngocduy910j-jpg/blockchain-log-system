import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PHP } from '@php-wasm/universal';
import { loadNodeRuntime } from '@php-wasm/node';

export async function createSource() {
  const php = new PHP(await loadNodeRuntime('8.3', { emscriptenOptions: { processId: 1 } }));
  // Execute the shipping PHP snapshot functions without the hosting bootstrap.
  const source = readFileSync(new URL('../blocklog-deposit.php', import.meta.url), 'utf8');
  const boundary = source.indexOf("if (($_SERVER['REQUEST_METHOD']");
  if (boundary < 0) throw new Error('Không xác định được phần đọc dữ liệu PHP.');
  php.mkdir('/app');
  php.writeFile('/app/snapshot.php', source.slice(0, boundary));
  php.writeFile('/app/fixture.php', readFileSync(new URL('fixture.php', import.meta.url)));
  const key = randomBytes(32).toString('hex');
  let scenario = 'pending';
  const scenarios = ['pending', 'paid', 'missing', 'wrongWallet', 'short'];
  let queue = Promise.resolve();
  function send(_endpoint, options) {
    const job = queue.then(async () => {
      php.writeFile(
        '/app/input.json',
        JSON.stringify({
          key,
          scenario,
          body: options.body,
          signature: options.headers['X-BlockLog-Signature'],
        }),
      );
      const response = await php.run({ scriptPath: '/app/fixture.php' });
      if (response.exitCode !== 0 || response.errors) throw new Error('Lỗi PHP cục bộ: ' + response.errors);
      const { payload, signature } = JSON.parse(response.text);
      return new Response(payload, { headers: { 'X-BlockLog-Signature': signature } });
    });
    queue = job.catch(() => {});
    return job;
  }
  return {
    key,
    url: 'https://local.invalid/blocklog-deposit.php',
    send,
    fixture: {
      current: () => scenario,
      select(value) {
        if (!scenarios.includes(value)) throw new Error('Tình huống không hợp lệ.');
        scenario = value;
      },
    },
  };
}
