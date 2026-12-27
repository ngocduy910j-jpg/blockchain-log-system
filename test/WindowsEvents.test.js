const { expect } = require('chai');
const { createCollector, toLog } = require('../backend/windowsEvents');
const { computeLogHash } = require('../backend/utils');

describe('Windows Event Log', () => {
  const event = { recordId: '22', timestamp: '2026-01-01T00:00:00.0000000Z', eventId: 4625, logonType: 2 };
  it('maps Security events and excludes unrelated fields', () => {
    const log = toLog('Security', { ...event, privateData: 'not retained' });
    expect(log.status).to.equal('FAILED');
    expect(log.level).to.equal('WARNING');
    expect(log.raw_data).not.to.include('privateData');
    expect(log.hash_sha256).to.equal(computeLogHash(log));
    expect(toLog('Security', { ...event, eventId: 4624 }).status).to.equal('SUCCESS');
    expect(() => toLog('System', event)).to.throw();
    expect(toLog('System', { ...event, eventId: 7001 }).status).to.equal(null);
    expect(toLog('System', { ...event, eventId: 7002 }).action).to.equal('LOGOFF');
  });
  it('uses record time when a record number is reused', () => {
    const a = toLog('Security', event);
    const b = toLog('Security', { ...event, timestamp: '2026-03-01T00:00:00Z' });
    expect(a.id).not.to.equal(b.id);
  });
  it('polls the readable channel without duplicating records or overlapping', async () => {
    const logs = new Map(),
      checks = [],
      cursors = [];
    const agent = createCollector({
      read: async (cursor) => {
        cursors.push(cursor.System);
        return {
          Security: { state: 'unavailable', events: [] },
          System: { state: 'ok', events: [{ ...event, eventId: 7001 }] },
        };
      },
      getById: async (id) => logs.get(id),
      save: async (log) => logs.set(log.id, { ...log, revision: 0 }),
      verify: async (log) => checks.push(log.revision),
      audit: async () => {},
    });
    await Promise.all([agent.collect(), agent.collect()]);
    await agent.collect();
    expect(cursors).to.deep.equal([0, '22']);
    expect(agent.state.error).to.equal(null);
    expect(agent.state.channels.Security).to.equal('unavailable');
    expect(checks).to.deep.equal([0]);
    expect(logs.size).to.equal(1);
  });
});
