const Database = require('better-sqlite3');
const { randomBytes } = require('node:crypto');

function createShop() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE wallets(id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0);
    INSERT INTO wallets(id) VALUES ('KH001'), ('KH002');
    CREATE TABLE orders(code TEXT PRIMARY KEY, customer TEXT NOT NULL, recipient TEXT NOT NULL,
      amount INTEGER NOT NULL, gross INTEGER NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE payments(code TEXT PRIMARY KEY, tx TEXT UNIQUE, amount INTEGER NOT NULL);
    CREATE TABLE credits(code TEXT PRIMARY KEY, wallet TEXT NOT NULL, amount INTEGER NOT NULL);
    CREATE TABLE changes(id INTEGER PRIMARY KEY, code TEXT, actor TEXT, action TEXT,
      at TEXT, previous TEXT, current TEXT);
  `);
  const get = (code) => db.prepare('SELECT * FROM orders WHERE code=?').get(code);
  function read(code) {
    const row = get(code);
    if (!row) return null;
    const payment = db.prepare('SELECT * FROM payments WHERE code=?').get(code);
    const change = db.prepare('SELECT * FROM changes WHERE code=? ORDER BY id DESC LIMIT 1').get(code);
    return {
      order: code,
      owner: row.recipient,
      net: String(row.amount),
      fees: '0',
      gross: String(row.gross),
      status: row.status,
      gateway: 'Cổng thử nghiệm',
      tx: payment?.tx || null,
      payments: payment ? [String(payment.amount)] : [],
      credits: db.prepare('SELECT wallet, CAST(amount AS TEXT) amount FROM credits WHERE code=?').all(code),
      change: { ...change, previous: JSON.parse(change.previous), current: JSON.parse(change.current) },
    };
  }
  const accounts = ['khach01', 'ctv01'];
  const tickets = new Map();
  const sessions = new Map();
  const random = () => randomBytes(24).toString('hex');
  const validAmount = (n) => Number.isSafeInteger(n) && n >= 1000 && n <= 100000000;
  function reject(message) {
    throw new Error(message);
  }
  const update = db.transaction((actor, body) => {
    const { action, amount, recipient, version } = body;
    const code = action === 'create' ? 'D' + randomBytes(5).toString('hex').toUpperCase() : body.code;
    const old = get(code);
    if (action === 'create' && actor === 'khach01') {
      if (!validAmount(amount)) reject('Số tiền từ 1.000 đến 100.000.000 đ.');
      if (db.prepare('SELECT count(*) n FROM orders').get().n >= 10) reject('Đã đủ 10 đơn trong phiên.');
      db.prepare("INSERT INTO orders VALUES (?, 'KH001','KH001',?,?,'pending',1)").run(code, amount, amount);
    } else {
      if (!old || old.version !== version) reject('Đơn đã thay đổi. Hãy tải lại.');
      if (action === 'pay' && actor === 'khach01' && old.status === 'pending') {
        db.prepare('INSERT INTO payments VALUES (?,?,?)').run(
          code,
          'GD' + randomBytes(6).toString('hex'),
          old.gross,
        );
        db.prepare("UPDATE orders SET status='received',version=version+1 WHERE code=?").run(code);
      } else if (actor === 'ctv01' && old.status === 'received' && ['edit', 'approve'].includes(action)) {
        if (action === 'edit') {
          if (!validAmount(amount) || !['KH001', 'KH002'].includes(recipient))
            reject('Thông tin ví không hợp lệ.');
          if (amount === old.amount && recipient === old.recipient) reject('Chưa thay đổi thông tin.');
          db.prepare('UPDATE orders SET amount=?,recipient=?,version=version+1 WHERE code=?').run(
            amount,
            recipient,
            code,
          );
        } else {
          db.prepare('INSERT INTO credits VALUES (?,?,?)').run(code, old.recipient, old.amount);
          db.prepare('UPDATE wallets SET balance=balance+? WHERE id=?').run(old.amount, old.recipient);
          db.prepare("UPDATE orders SET status='completed',version=version+1 WHERE code=?").run(code);
        }
      } else reject('Không có quyền hoặc trạng thái đơn không phù hợp.');
    }
    db.prepare('INSERT INTO changes(code,actor,action,at,previous,current) VALUES (?,?,?,?,?,?)').run(
      code,
      actor,
      action,
      new Date().toISOString(),
      JSON.stringify(old || null),
      JSON.stringify(get(code)),
    );
    return code;
  });

  function mount(app, monitor, admin) {
    const prefix = '/api/shop';
    app.use(prefix, (_, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    });
    app.post(prefix + '/launch', ...admin, (req, res) => {
      const actor = req.body.actor;
      if (!accounts.includes(actor)) return res.sendStatus(400);
      const ticket = random();
      tickets.set(ticket, { actor, expires: Date.now() + 60000 });
      res.json({ success: true, ticket });
    });
    app.post(prefix + '/session', (req, res) => {
      const ticket = tickets.get(req.body.ticket);
      if (!ticket || ticket.expires < Date.now()) return res.sendStatus(401);
      tickets.delete(req.body.ticket);
      const token = random();
      sessions.set(token, { actor: ticket.actor, expires: Date.now() + 4 * 3600000 });
      res.json({ token });
    });
    app.use(prefix, (req, res, next) => {
      const session = sessions.get(req.headers.authorization?.replace(/^Bearer /, ''));
      if (!session || session.expires < Date.now()) return res.sendStatus(401);
      req.actor = session.actor;
      next();
    });
    app.get(prefix, (req, res) => {
      const staff = req.actor === 'ctv01';
      const orders = db
        .prepare(
          `SELECT o.*,p.tx,c.amount credited,c.wallet FROM orders o
        LEFT JOIN payments p USING(code) LEFT JOIN credits c USING(code)
        WHERE ?=1 OR customer='KH001' ORDER BY o.rowid DESC`,
        )
        .all(Number(staff));
      const wallets = db.prepare("SELECT * FROM wallets WHERE ?=1 OR id='KH001'").all(Number(staff));
      res.json({ actor: req.actor, orders, wallets });
    });
    // Keep mutations and observations in order, including quick successive edits.
    let busy = false;
    let pending;
    async function sync() {
      await monitor.poll(pending);
      if (!monitor.list().some((x) => x.code === pending && x.anchored && !x.error))
        reject('Chưa xác minh được mốc.');
      pending = null;
    }
    app.post(prefix, async (req, res) => {
      if (busy) return res.status(409).json({ error: 'Đang ghi sổ, vui lòng thử lại.' });
      busy = true;
      try {
        if (pending) await sync();
        pending = update(req.actor, req.body);
        await sync();
        res.json({ success: true });
      } catch (e) {
        res
          .status(409)
          .json({
            error: pending
              ? 'Đơn đã lưu, đang chờ đối soát. Hãy tải lại trước khi tiếp tục.'
              : e.code || e instanceof TypeError
                ? 'Dữ liệu không hợp lệ.'
                : e.message,
          });
      } finally {
        busy = false;
      }
    });
    setInterval(async () => {
      for (const map of [tickets, sessions])
        for (const [k, v] of map) if (v.expires < Date.now()) map.delete(k);
      if (busy || !pending) return;
      busy = true;
      try {
        await sync();
      } catch (e) {
        console.warn(e.message);
      } finally {
        busy = false;
      }
    }, 5000).unref();
  }
  function history(code, through) {
    return db
      .prepare('SELECT * FROM changes WHERE code=? AND id<=? ORDER BY id DESC')
      .all(code, through)
      .map((c) => ({ ...c, previous: JSON.parse(c.previous), current: JSON.parse(c.current) }));
  }
  return { read, mount, history };
}
module.exports = { createShop };
