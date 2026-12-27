const path = require('node:path'), f = require('node:fs'), A = require('node:assert/strict');
const base = process.argv[2] === 'client' ? process.env.KHUX_PARTY_DIR : f.mkdtempSync(path.join(require('node:os').tmpdir(), 'isolated-pair-'));
if (process.argv[2] !== 'client') {
  require('./test-fixtures/lobby-party')(base)('fixture-party', 4231);
}
function client() {
  const a = require('node:assert/strict'), slot = +process.env.KHUX_PARTY_SLOT;
  console.log = console.warn = () => {};
  const threads = require('node:worker_threads'), Worker = threads.Worker;
  threads.Worker = class extends Worker {
    constructor(filename, opts) {
      a.equal(path.basename(filename), 'photon.js');
      super(require.resolve('./test-fixtures/multiplayer-worker'), opts);
    }
  };
  delete process.env.KHUX_PHOTON_THREAD;
  delete process.env.KHUX_PHOTON;
  const server = require('./server'), t = server._test;
  function call(fn, ...args) {
    let output;
    fn({ writeHead(c) { a.equal(c, 200); }, end(b) { output = b.toString(); } }, ...args);
    return output;
  }
  const multi = (kind, body) => JSON.parse(call(res => server.multi().respond(kind, res, body)));
  call(t.respondUserCreate, { name: slot ? 'Visitor' : 'Leader', unionId: 1 });
  const c = server.multi().current(), event = c.event.eventKey, multiId = c.row.multiId;
  const status = multi('multistatus');
  a.equal(status.multiEvents[0].multiId, multiId);
  a.deepEqual(status.multiUsers.map(u => u.supportUserId), slot ? [1] : [2]);
  const page = call(t.respondMultiWeb, '/web/multi/event/' + encodeURIComponent(event) + '?from=catalog');
  const url = page.match(/\/web\/multi\/lobby\/[a-f0-9-]+\//)?.[0];
  a.ok(url);
  const create = () => multi('multicreate', { multiId });
  const w = server.multi().startPhoton(() => { });
  w.ref();
  a.ok(w instanceof Worker);
  w.on('message', r => { if (r[0] === 'RESULT')
    process.send(r[1]); });
  if (!slot) {
    const cancel = JSON.parse(call(t.respondMultiPost, url + 'ready'));
    a.deepEqual(cancel.ready, [true, false]);
    a.deepEqual(JSON.parse(call(t.respondMultiPost, url + 'cancel')).ready, [false, false]);
  }
  // Exercise different local histories through stock handlers.
  for (let i = 0; i < (slot ? 0 : 4); i++)
    create();
  process.on('message', op => {
    try {
      if (['open', 'send', 'messages', 'disconnect'].includes(op))
        return w.postMessage({ dry: op, multiId });
      if (op === 'start') {
        const r = t.player.multiRoom;
        const response = multi('multistart', { multiId, multiRoomId: r.roomId, multiStageId: r.multiStageId, roomCreateUserId: 1, userKeybladeId: slot + 1, isSteal: 0 });
        return process.send({ blade: response.userKeybladeId });
      }
      if (op === 'create') {
        const r = create(), open = t.player.multiRoom;
        a.ok(r.multiStageId > 0 && r.multiRoomId > 0 && r.timeMissionIds.length > 0);
        a.equal(r.multiStageId, open.multiStageId);
        a.equal(r.multiRoomId, open.roomId);
        a.deepEqual(r.timeMissionIds, open.timeMissionIds);
        a.ok(Array.isArray(r.userEnemyDropItems) && Array.isArray(r.userTreasures));
        process.send({ room: r.multiRoomId, stage: r.multiStageId, missions: r.timeMissionIds,
          drops: r.userEnemyDropItems.length, treasures: r.userTreasures.length });
      }
      else {
        const r = JSON.parse(call(op === 'state' ? t.respondMultiWeb : t.respondMultiPost, url + op));
        process.send({ ready: r.ready, both: r.both });
      }
    }
    catch (e) {
      process.send({ failure: e.name, op });
    }
  });
  process.send({ pid: process.pid, slot, multiId, seq: t.player.multiRoomSeq || 0, worker: w.threadId });
}
