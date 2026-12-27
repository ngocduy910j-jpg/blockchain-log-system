const { expect } = require('chai');
const express = require('express');
const { createShop } = require('../backend/shop');
const { createMonitor } = require('../backend/deposits');

describe('Website nạp thử', function () {
  let server, base, monitor;
  before(async function () {
    const shop = createShop(),
      rows = new Map(),
      app = express();
    app.use(express.json());
    monitor = createMonitor({
      read: shop.read,
      save: async (row) => rows.set(row.id, { ...row, blockchain_tx_hash: 'test' }),
      getById: (id) => rows.get(id),
      check: async () => ({ isIntact: true }),
    });
    shop.mount(app, monitor, [
      (req, res, next) => (req.headers.authorization === 'Bearer test-admin' ? next() : res.sendStatus(403)),
    ]);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = 'http://127.0.0.1:' + server.address().port + '/api/shop';
  });
  after(() => server.close());
  async function call(token, body, path = '', status = 200) {
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(r.status).to.equal(status);
    if (status === 200) return r.json();
  }
  async function login(actor) {
    const { ticket } = await call('test-admin', { actor }, '/launch');
    const { token } = await call('', { ticket }, '/session');
    await call('', { ticket }, '/session', 401);
    return token;
  }
  it('chặn sai quyền và duyệt hai lần, cộng đúng ví khi không sửa', async () => {
    const customer = await login('khach01'),
      staff = await login('ctv01');
    await call(customer, { actor: 'ctv01' }, '/launch', 403);
    await call(staff, { action: 'create', amount: 500000 }, '', 409);
    await call(customer, { action: 'create', amount: 500000 });
    const { code } = (await call(customer)).orders[0];
    await call(customer, { action: 'pay', code, version: 1 });
    const approve = { action: 'approve', code, version: 2 };
    await call(customer, approve, '', 409);
    await call(staff, approve);
    await call(staff, approve, '', 409);
    expect((await call(customer)).wallets[0].balance).to.equal(500000);
    expect(monitor.list()[0].issues).to.deep.equal([]);
  });
  it('đối chiếu mốc gốc và lưu đúng tài khoản sửa ví', async () => {
    const customer = await login('khach01'),
      staff = await login('ctv01');
    await call(customer, { action: 'create', amount: 300000 });
    const { code } = (await call(customer)).orders[0];
    await call(customer, { action: 'pay', code, version: 1 });
    await call(staff, { action: 'edit', code, version: 2, recipient: 'KH002', amount: 100000 });
    const entry = monitor.list().find((o) => o.code === code);
    expect(entry.current.change.actor).to.equal('ctv01');
    expect(entry.current.change.previous.amount).to.equal(300000);
    expect(entry.issues).to.include('Ví nhận đã thay đổi');
    await call(staff, { action: 'approve', code, version: 3 });
    expect(monitor.list().find((o) => o.code === code).issues).to.include('Cộng nhầm ví nhận');
    expect((await call(customer)).orders[0].wallet).to.equal('KH002');
  });
});
