import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSource } from './source.mjs';
import deposits from '../../../backend/deposits.js';
test('PHP local: đối soát D001 theo bốn tình huống', async () => {
  const config = await createSource();
  const read = deposits.signedReader(config.url, config.key, config.send);
  assert.equal(await read('D002'), null);
  const first = await read('D001');
  assert.equal(first.status, 'pending');
  for (const [state, expected] of [
    ['paid', []],
    ['missing', ['Đơn hoàn thành nhưng thiếu lịch sử cộng ví']],
    ['wrongWallet', ['Cộng nhầm ví nhận']],
    ['short', ['Số tiền cộng ví không khớp']],
    ['paid', []],
  ]) {
    config.fixture.select(state);
    const current = await read('D001', first.ticket);
    assert.deepEqual(deposits.compareDeposit(first, current), expected);
  }
  assert.throws(() => config.fixture.select('invalid'));
});
