const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { computeLogHash, generateLogId } = require('./utils');

const orderPattern = /^[A-Za-z0-9_-]{1,50}$/;
const amount = /^(?:0|[1-9]\d{0,18})(?:\.\d{1,8})?$/;
const alias = /^[a-f0-9]{16}$/;
function signedReader(url, key, send = fetch) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    throw new Error('Cấu hình kết nối không hợp lệ.');
  const sign = (text) => createHmac('sha256', key).update(text).digest('hex');
  return async (order, ticket = '') => {
    const nonce = randomBytes(16).toString('hex');
    const body = JSON.stringify({ order, ticket, nonce, time: Math.floor(Date.now() / 1000) });
    const response = await send(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body,
      headers: { 'Content-Type': 'application/json', 'X-BlockLog-Signature': sign('request:' + body) },
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const text = await response.text();
    const signature = response.headers.get('x-blocklog-signature') || '';
    if (
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(sign('response:' + nonce + ':' + text)))
    )
      throw new Error('Chữ ký phản hồi không hợp lệ');
    const data = JSON.parse(text);
    if (data === null || data.missing === true) return data;
    if (
      !/^\d+\.[a-f0-9]{64}$/.test(data.ticket) ||
      !alias.test(data.owner) ||
      !orderPattern.test(data.order) ||
      !['net', 'fees', 'gross'].every((k) => amount.test(data[k])) ||
      !(data.tx === null || alias.test(data.tx)) ||
      typeof data.status !== 'string' ||
      typeof data.gateway !== 'string' ||
      !Array.isArray(data.payments) ||
      !data.payments.every((v) => amount.test(v)) ||
      !Array.isArray(data.credits) ||
      !data.credits.every((c) => alias.test(c.wallet) && amount.test(c.amount))
    )
      throw new Error('Dữ liệu không hợp lệ');
    return data;
  };
}

// Compare the order with its first snapshot, not with the last poll.
// A legitimate pending -> completed transition is not a data violation.
function compareDeposit(first, current, settled) {
  if (current.missing) return ['Không tìm thấy đơn đã ghi nhận'];
  const issues = [];
  for (const [field, label] of Object.entries({
    order: 'Mã đơn',
    owner: 'Ví nhận',
    net: 'Số tiền cộng ví',
    fees: 'Phí',
    gross: 'Số tiền phải trả',
    gateway: 'Cổng thanh toán',
  })) {
    if (first[field] !== current[field]) issues.push(label + ' đã thay đổi');
  }
  const bound = settled || first;
  if (bound.tx && current.tx !== bound.tx) issues.push('Mã giao dịch đã thay đổi');
  if (bound.status === 'completed' && current.status !== 'completed')
    issues.push('Đơn đã rời trạng thái hoàn thành');
  if (current.tx && current.payments.length !== 1)
    issues.push('Chưa đối chiếu được duy nhất một giao dịch cổng');
  if (current.payments.some((value) => value !== first.gross))
    issues.push('Số tiền trên cổng khác số tiền phải trả');
  if (current.status === 'completed' && !current.credits.length)
    issues.push('Đơn hoàn thành nhưng thiếu lịch sử cộng ví');
  if (current.status !== 'completed' && current.credits.length)
    issues.push('Có lịch sử cộng ví khi đơn chưa hoàn thành');
  if (current.credits.length > 1) issues.push('Nhiều lần cộng ví cho một đơn');
  for (const credit of current.credits) {
    if (credit.wallet !== first.owner) issues.push('Cộng nhầm ví nhận');
    if (credit.amount !== first.net) issues.push('Số tiền cộng ví không khớp');
  }
  return [...new Set(issues)];
}

function createMonitor({ read, save, getById, check }) {
  const watched = new Map();
  async function record(code, snapshot, issues, firstId) {
    const type = issues.length ? 'DEPOSIT_MISMATCH' : firstId ? 'DEPOSIT_UPDATE' : 'DEPOSIT_SNAPSHOT';
    const log = {
      id: generateLogId(),
      timestamp: new Date().toISOString(),
      level: issues.length ? 'CRITICAL' : 'INFO',
      event_type: type,
      description: 'Đơn nạp ' + code + ' · ' + (issues.join(' · ') || snapshot.status),
      source_ip: null,
      destination_ip: null,
      source_port: null,
      destination_port: null,
      protocol: 'HTTPS',
      username: snapshot.change?.actor || null,
      status: null,
      action: snapshot.change?.action || 'DEPOSIT_RECONCILE',
      raw_data: JSON.stringify({ source: 'napthe', firstId, snapshot, issues }),
    };
    log.hash_sha256 = computeLogHash(log);
    await save(log);
    return log.id;
  }
  async function anchor(id) {
    const row = await getById(id);
    if (!row?.blockchain_tx_hash) return false;
    const proof = await check(id, computeLogHash(row));
    if (!proof.isIntact) throw new Error('Mốc dữ liệu đã bị sửa');
    return true;
  }
  async function poll(code) {
    if (typeof code !== 'string' || !orderPattern.test(code)) throw new Error('Mã đơn không hợp lệ.');
    if (!watched.has(code) && watched.size >= 10) throw new Error('Tối đa 10 đơn thử trong một phiên.');
    const item = watched.get(code) || { code };
    if (item.busy) return;
    item.busy = true;
    watched.set(code, item);
    try {
      const response = await read(code, item.ticket);
      if (!response || (!item.firstId && (response.missing || response.order !== code))) {
        watched.delete(code);
        throw new Error('Không tìm thấy đơn thuộc tài khoản thử nghiệm.');
      }
      const { ticket, ...current } = response;
      item.proofs ||= new Map();
      if (!item.firstId) {
        item.ticket = ticket;
        item.firstId = await record(code, current, [], null);
        item.first = current;
        item.lastId = item.firstId;
        if (current.change) item.proofs.set(current.change.id, item.firstId);
        item.previous = JSON.stringify([current, []]);
      }
      item.anchored = await anchor(item.firstId);
      const issues = compareDeposit(item.first, current, item.settled);
      const signature = JSON.stringify([current, issues]);
      if (signature !== item.previous) {
        item.lastId = await record(code, current, issues, item.firstId);
        if (current.change) item.proofs.set(current.change.id, item.lastId);
        item.previous = signature;
      }
      if (!item.settled && current.status === 'completed' && !issues.length) item.settled = current;
      item.current = current;
      item.issues = issues;
      item.checked = new Date().toISOString();
      item.error = null;
    } catch (e) {
      if (!item.firstId) watched.delete(code);
      item.anchored = false;
      item.error =
        {
          'HTTP 403': 'Website từ chối chữ ký. Kiểm tra khóa và ID tài khoản thử.',
          'HTTP 404': 'Không tìm thấy blocklog-deposit.php trên domain đã cấu hình.',
          'HTTP 503': 'Website chưa cấu hình khóa hoặc ID tài khoản thử.',
          'HTTP 500': 'Kiểm tra PDO MySQL, vendor và cấu hình database của website.',
          'HTTP 400': 'Kiểm tra mã đơn và đồng hồ của hai máy.',
          'Mốc dữ liệu đã bị sửa': 'Bằng chứng gốc không còn khớp Blockchain.',
        }[e.message] || 'Không đối soát được. Kiểm tra kết nối, chữ ký và bằng chứng Blockchain.';
      if (!watched.has(code) && e.message.startsWith('Không tìm thấy đơn')) throw e;
      throw new Error(item.error);
    } finally {
      item.busy = false;
    }
  }
  function list() {
    return [...watched.values()]
      .filter((i) => i.current)
      .map(({ code, firstId, lastId, first, current, issues, checked, anchored, error }) => ({
        code,
        firstId,
        lastId,
        first,
        current,
        issues,
        checked,
        anchored,
        error,
      }));
  }
  return { poll, list, proofFor: (code, id) => watched.get(code)?.proofs.get(id) };
}

function startDeposits(app, config) {
  const { logOps, userOps } = require('./database');
  const { requireAuth, requireRole } = require('./auth').createAuthMiddleware(userOps);
  const monitor = createMonitor({
    read: config.shop?.read || signedReader(config.url, config.key, config.send),
    getById: logOps.getById,
    save: require('./workflows').save,
    check: require('./blockchain').verifyOnBlockchain,
  });
  const handlers = [requireAuth, requireRole('ADMIN')];
  if (config.shop) config.shop.mount(app, monitor, handlers);
  const fixture = config.fixture;
  if (fixture) {
    let busy = false;
    app.post('/api/deposits/local', ...handlers, async (req, res) => {
      if (busy) return res.status(409).json({ success: false, error: 'Đang kiểm tra, vui lòng thử lại.' });
      busy = true;
      try {
        if (!monitor.list().some((entry) => entry.code === 'D001' && entry.anchored)) {
          if (fixture.current() !== 'pending')
            throw new Error('Mốc gốc không khả dụng. Hãy xác minh lại bằng chứng.');
          await monitor.poll('D001');
        }
        const entry = monitor.list().find((i) => i.code === 'D001');
        if (!entry?.anchored || entry.error) throw new Error('Chưa xác minh được mốc gốc.');
        fixture.select(req.body?.scenario);
        await monitor.poll('D001');
        res.json({ success: true });
      } catch (e) {
        res.status(400).json({ success: false, error: e.message });
      } finally {
        busy = false;
      }
    });
  }
  app.get('/api/deposits', ...handlers, (_, res) =>
    res
      .set('Cache-Control', 'no-store')
      .json({ success: true, data: monitor.list().map(entry => config.shop
        ? { ...entry, history: config.shop.history(entry.code, entry.current.change.id)
          .map(row => ({ ...row, proof:monitor.proofFor(entry.code,row.id) })) }
        : entry), local: fixture?.current(), shop: Boolean(config.shop) }),
  );
  app.post('/api/deposits', ...handlers, async (req, res) => {
    if (config.shop) return res.status(403).json({ success: false, error: 'Đơn được theo dõi tự động.' });
    try {
      await monitor.poll(req.body?.order);
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ success: false, error: e.message });
    }
  });
  app.post('/api/deposits/preview', ...handlers, (req, res) => {
    const item = monitor.list().find((i) => i.code === req.body?.order);
    if (!item || !item.anchored || item.error || item.current.missing || item.issues.length)
      return res
        .status(409)
        .json({ success: false, error: 'Cần mốc Blockchain hợp lệ và đơn chưa có sai lệch.' });
    const proposed = req.body.amount;
    if (typeof proposed !== 'string' || !amount.test(proposed))
      return res.status(400).json({ success: false, error: 'Số tiền không hợp lệ.' });
    const copy = {
      ...item.current,
      net: proposed,
      owner: req.body.changeWallet === true ? 'DEMO' : item.current.owner,
    };
    res.json({ success: true, data: compareDeposit(item.first, copy) });
  });
  async function tick() {
    for (const { code } of monitor.list()) await monitor.poll(code).catch(() => {});
    setTimeout(tick, 10000).unref();
  }
  if (config.shop) return;
  if (fixture) monitor.poll('D001').catch(console.error).finally(tick);
  else tick();
}
module.exports = { compareDeposit, createMonitor, signedReader, startDeposits };
