'use strict';
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { Worker, parentPort, workerData, MessageChannel } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');

function game() {
  const server = require('./server'), t = server._test;
  const player = t.player;
  function call(fn, body) {
    let out;
    fn({ writeHead(status) { assert.equal(status, 200); }, end(bytes) { out = JSON.parse(bytes); } }, body);
    return out;
  }
  if (!player.created) call(t.respondUserCreate, { name: 'Fixture ' + workerData.slot, unionId: 1 });
  const entry = t.raidIndex().entries.find(e => e.stageId === 980064);
  assert.equal(entry.key, 'WW-W-2019-10-07/Beginner');
  // One served weekly row in each character's actual Shop week.
  const week = t.storyCtx();
  Object.assign(entry, { start: week.shopFrom, end: week.shopTo });
  t.raidIndex().entries = [entry];
  const api = t.raid();
  parentPort.on('message', ({ op, payload }) => {
    if (op === 'spawn') player.ap = 100;
    if (op === 'spawn') api.onStageClear(entry.stageId, { raidPoint: 9000 });
    const data = call(api[op === 'spawn' ? 'list' : op], payload);
    parentPort.postMessage({ data });
  });
}
async function exercise() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'raids-'));
  const profiles = [0, 1].map(i => path.join(dir, 'fixture-' + i));
  profiles.forEach(p => fs.writeFileSync(p, '{"created":false}'));
  require('./test-fixtures/lobby-party')(dir)('synthetic', 33);
  let workers = [];
  async function stop() { await Promise.all(workers.map(w => w.terminate())); }
  function open() {
    const raids = require('./raid-store').hosted(profiles);
    const { port1, port2 } = new MessageChannel();
    workers = [port1, port2].map((support, slot) => new Worker(__filename, {
      workerData: { hostedPlayer: true, raids, slot, support }, transferList: [support],
      stdout: true, stderr: true, env: { ...process.env, KHUX_SAVE: profiles[slot], KHUX_PARTY_DIR: dir,
        KHUX_PARTY_SLOT: String(slot), KHUX_LOG_DIR: path.join(dir, 'logs-' + slot) },
    }));
    return workers.map(w => {
      w.stdout.resume();
      w.stderr.resume();
      return async (op, payload) => {
        w.postMessage({ op, payload });
        for (;;) {
          const [message] = await once(w, 'message');
          if (message.data) return message;
        }
      };
    });
  }
  try {
    let [leader, guest] = open();
    const request = (await leader('spawn')).data.selfRaid.raid;
    assert.equal(request.parts[0].hp, 150000000);
    const { raidId } = request;
    await leader('start', { raidId, userKeybladeId: 1 });
    await leader('clear', { parts: [], getPoint: { lux: 0 } });
    assert.equal((await guest('list')).data.raids[0].raid.raidId, raidId);
    assert.equal((await guest('start', { raidId })).data.raid.useAp, 10);
    await guest('clear', { parts: [{ partsId: request.parts[0].partsId, hp: 0 }], getPoint: { lux: 100 } });
    await stop();
    [leader, guest] = open();
    for (const call of [leader, guest]) {
      const result = await call('reward');
      assert.equal(result.data.raidRewards[0].raidId, raidId);
      assert.ok([150, 210].includes(result.data.userData.userPoint.raidSpherePoint));
      assert.equal((await call('reward')).data.raidRewards.length, 0);
    }
    const reverse = (await guest('spawn')).data.selfRaid.raid;
    await guest('start', { raidId: reverse.raidId });
    await guest('clear', { parts: [], getPoint: { lux: 0 } });
    assert.equal((await leader('list')).data.raids[0].discoverer.userId, 2);
    const both = await Promise.all([leader, guest].map(call => call('start', { raidId: reverse.raidId })));
    assert.deepEqual(both.map(r => r.data.discovererUserId), [2, 2]);
    const clear = { parts: [{ partsId: reverse.parts[0].partsId, hp: 50000000 }], getPoint: { lux: 1 } };
    const clears = await Promise.all([leader('clear', clear), guest('clear', clear)]);
    assert.deepEqual(clears.map(r => r.data.raidTimeStatus).sort(), [1, 3]);
    for (const call of [leader, guest]) {
      assert.equal((await call('reward')).data.raidRewards.length, 1);
      assert.equal((await call('reward')).data.raidRewards.length, 0);
    }
  } finally {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
if (parentPort) game();
else exercise().then(() => console.log('PASS hosted raid across two character workers and reload'));
