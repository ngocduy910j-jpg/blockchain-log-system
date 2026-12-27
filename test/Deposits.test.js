const { expect } = require('chai');
const { createHmac } = require('node:crypto');
const { signedReader, compareDeposit, createMonitor } = require('../backend/deposits');
const { computeLogHash } = require('../backend/utils');
const first = {
  order: 'D123',
  owner: '1111111111111111',
  net: '100000',
  gross: '102000',
  fees: '2000',
  status: 'pending',
  gateway: 'Localbank_MB',
  tx: null,
  credits: [],
  payments: [],
};
const paid = {
  ...first,
  status: 'completed',
  tx: '3333333333333333',
  payments: ['102000'],
  credits: [{ wallet: first.owner, amount: '100000' }],
};
describe('Đối soát đơn nạp', () => {
  it('tách tiền thực nhận khỏi tiền chuyển có phí và phát hiện đổi người nhận', () => {
    expect(compareDeposit(first, paid)).to.deep.equal([]);
    expect(compareDeposit(first, { ...paid, credits: [] })).to.have.length(1);
    expect(
      compareDeposit(first, { ...paid, credits: [{ amount: '1', wallet: 'other' }], payments: ['100000'] }),
    ).to.have.length(3);
    expect(compareDeposit(first, { ...paid, credits: [...paid.credits, ...paid.credits] })).to.have.length(1);
    expect(compareDeposit(first, first, paid)).to.have.length(2);
    expect(compareDeposit(first, { missing: true })).to.have.length(1);
  });
  it('kiểm tra chữ ký hai chiều và từ chối phản hồi cũ', async () => {
    const key = 'b'.repeat(64);
    const sign = (v) => createHmac('sha256', key).update(v).digest('hex');
    let reply;
    const read = signedReader('https://example.test/blocklog-deposit.php', key, async (_, options) => {
      expect(options.headers['X-BlockLog-Signature']).to.equal(sign('request:' + options.body));
      const { nonce } = JSON.parse(options.body);
      const payload = JSON.stringify({ ...first, ticket: '1.' + 'a'.repeat(64) });
      reply ||= sign('response:' + nonce + ':' + payload);
      return new Response(payload, { headers: { 'X-BlockLog-Signature': reply } });
    });
    expect((await read(first.order)).owner).to.equal(first.owner);
    let rejected = false;
    try {
      await read(first.order);
    } catch {
      rejected = true;
    }
    expect(rejected).to.equal(true);
    expect(() => signedReader('http://example.test', key)).to.throw();
  });
  it('không ghi lặp, không sửa mốc, giữ bằng chứng và không báo sạch khi mất kết nối', async () => {
    const stored = new Map(),
      hashes = new Map();
    let source = first;
    const monitor = createMonitor({
      read: async () => {
        if (!source) throw new Error('offline');
        return { ...source, ticket: 'private' };
      },
      save: async (log) => {
        stored.set(log.id, { ...log, blockchain_tx_hash: 'proof' });
        hashes.set(log.id, log.hash_sha256);
      },
      getById: (id) => stored.get(id),
      check: async (id, hash) => ({ isIntact: hashes.get(id) === hash }),
    });
    const poll = () => monitor.poll(first.order);
    await poll();
    await poll();
    expect(stored.size).to.equal(1);
    source = paid;
    await poll();
    expect(monitor.list()[0].issues).to.deep.equal([]);
    source = { ...paid, owner: '2222222222222222', net: '1' };
    await poll();
    await poll();
    const state = monitor.list()[0];
    expect(state.issues).to.have.length(2);
    expect(stored.size).to.equal(3);
    expect(stored.get(state.lastId).event_type).to.equal('DEPOSIT_MISMATCH');
    expect(JSON.stringify(state)).not.to.include('private');
    expect(computeLogHash(stored.get(state.firstId))).to.equal(hashes.get(state.firstId));
    source = null;
    await poll().catch(() => {});
    expect(monitor.list()[0].error).to.be.a('string');
    source = paid;
    stored.get(state.firstId).description = 'changed';
    await poll().catch(() => {});
    expect(monitor.list()[0].error).to.be.a('string');
  });
});
