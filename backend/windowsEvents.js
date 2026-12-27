const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { computeLogHash } = require('./utils');

const channels = {
  Security: {
    provider: 'Microsoft-Windows-Security-Auditing',
    4624: 'Đăng nhập thành công',
    4625: 'Đăng nhập thất bại',
  },
  System: {
    provider: 'Microsoft-Windows-Winlogon',
    7001: 'Thông báo đăng nhập',
    7002: 'Thông báo đăng xuất',
  },
};

function toLog(channel, event) {
  const { eventId, recordId, timestamp, logonType } = event;
  const source = channels[channel];
  if (
    !Number.isInteger(eventId) ||
    !source?.[eventId] ||
    !/^\d{1,20}$/.test(recordId) ||
    !Number.isFinite(Date.parse(timestamp))
  ) {
    throw new Error('Sự kiện Windows không hợp lệ');
  }
  const raw = {
    source: 'Windows Event Log',
    channel,
    provider: source.provider,
    eventId,
    recordId,
    timestamp,
    logonType: Number.isInteger(logonType) ? logonType : null,
  };
  const key = createHash('sha256')
    .update(JSON.stringify([channel, recordId, timestamp]))
    .digest('hex');
  const log = {
    id: 'WIN-' + key.slice(0, 24),
    timestamp: new Date(timestamp).toISOString(),
    event_type: 'WINDOWS_' + eventId,
    level: eventId === 4625 ? 'WARNING' : 'INFO',
    description: source[eventId] + ' · Windows ' + channel + ' · Record ID ' + recordId,
    action: eventId === 7002 ? 'LOGOFF' : 'LOGON',
    status: eventId === 4625 ? 'FAILED' : eventId === 4624 ? 'SUCCESS' : null,
    source_ip: null,
    destination_ip: null,
    source_port: null,
    destination_port: null,
    protocol: null,
    username: null,
    raw_data: JSON.stringify(raw),
  };
  log.hash_sha256 = computeLogHash(log);
  return log;
}

async function readEvents(cursor) {
  const exe = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const { stdout } = await promisify(execFile)(
    exe,
    [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      path.join(__dirname, '../scripts/read-windows.ps1'),
      '-SecurityCursor',
      String(cursor.Security),
      '-SystemCursor',
      String(cursor.System),
    ],
    { windowsHide: true, timeout: 20000, encoding: 'utf8' },
  );
  return JSON.parse(stdout.trim());
}

function createCollector({ read = readEvents, getById, save, verify, audit }) {
  const cursor = { Security: 0, System: 0 };
  const state = {
    enabled: true,
    interval: 10,
    checked: null,
    busy: false,
    error: null,
    channels: { Security: 'waiting', System: 'waiting' },
  };
  async function collect() {
    if (state.busy) return;
    state.busy = true;
    let added = 0;
    try {
      const batch = await read(cursor);
      state.error = null;
      for (const channel of Object.keys(channels)) {
        const result = batch[channel];
        state.channels[channel] = result.state;
        if (result.state !== 'ok') continue;
        for (const event of result.events) {
          const log = toLog(channel, event);
          if (!(await getById(log.id))) {
            const proof = await save(log);
            added++;
            if (proof) await verify(await getById(log.id), 'Windows Collector');
          }
          cursor[channel] = event.recordId;
        }
      }
      if (added)
        await audit({
          action: 'WINDOWS_IMPORT',
          log_id: null,
          performed_by: 'Windows Collector',
          details: JSON.stringify({ count: added }),
        });
      state.checked = new Date().toISOString();
    } catch (err) {
      console.warn('Windows Collector:', err.code || err.name);
      state.error = 'Không hoàn tất thu thập. Kiểm tra PowerShell và quyền đọc nhật ký Windows.';
    } finally {
      state.busy = false;
    }
  }
  return { state, collect };
}

// Only mounted by the explicit, loopback-only Windows demo launcher.
function startWindows(app) {
  const { dbAll, logOps, userOps, auditOps } = require('./database');
  const { requireAuth } = require('./auth').createAuthMiddleware(userOps);
  const collector = createCollector({
    getById: logOps.getById,
    save: require('./workflows').save,
    verify: require('./integrity').verify,
    audit: auditOps.insert,
  });
  app.get('/api/windows-events', requireAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const page = Math.max(1, Math.min(1000000, parseInt(req.query.page, 10) || 1));
      const id = Number(req.query.event);
      const filter = [4624, 4625, 7001, 7002].includes(id) ? ' AND event_type = ?' : '';
      const params = filter ? ['WINDOWS_' + id] : [];
      const where = " FROM security_logs WHERE id GLOB 'WIN-*'" + filter;
      const [{ count }] = await dbAll('SELECT COUNT(*) AS count' + where, params);
      const rows = await dbAll(
        'SELECT id,timestamp,integrity,blockchain_tx_hash,raw_data' +
          where +
          ' ORDER BY timestamp DESC,id DESC LIMIT 15 OFFSET ?',
        [...params, (page - 1) * 15],
      );
      const logs = rows.map(({ raw_data, ...log }) => ({ ...log, event: JSON.parse(raw_data) }));
      res.json({ success: true, data: { ...collector.state, count, logs } });
    } catch {
      res.status(500).json({ success: false, error: 'Không đọc được dữ liệu Windows.' });
    }
  });
  const poll = async () => {
    await collector.collect();
    setTimeout(poll, collector.state.interval * 1000).unref();
  };
  poll();
}
module.exports = { createCollector, toLog, startWindows };
