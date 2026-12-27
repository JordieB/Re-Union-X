'use strict';
const assert = require('node:assert/strict'), { once } = require('node:events');
const source = require('node:fs').readFileSync(require.resolve('./photon'), 'utf8');
// Exercise the patched launcher with a socket-free worker entry and fail on fallback.
const launcher = source.slice(source.indexOf('function startPhoton('), source.indexOf('function startSocket('));
const startWorker = new Function('__filename', 'require', 'startSocket', 'partyLaunch', launcher + 'return startPhoton;')(
  require.resolve('./test-fixtures/game-worker'), require, () => assert.fail('unexpected fallback'), require('./party-launch'));
const fixture = require('./test-fixtures/native-party')();
const workers = [];
function worker(index) {
  fixture.slot(index);
  const w = startWorker(0, () => {});
  workers.push(w);
  w.ref();
  return async command => {
    const pending = once(w, 'message');
    w.postMessage(command);
    return (await pending)[0][0];
  };
}

// Give the two Details contexts different wall times without changing the OS.
async function sample() {
  const { AsyncLocalStorage } = require('node:async_hooks'), slots = new AsyncLocalStorage();
  const { mock } = require('node:test'), web = require('./party-lobby-web');
  const multi = () => ({ current: () => ({ event: { eventKey: 'spring' }, row: { multiId: 7 } }) });
  const io = require('node:fs/promises'), rename = io.rename, now = Date.now;
  let requests = 0;
  const clock = mock.method(Date, 'now', () => now() + (slots.getStore() === 0 ? 158 : 0));
  const write = mock.method(io, 'rename', async (src, dest) => {
    await rename(src, dest);
    if (dest.endsWith('party-clock-1.json')) requests++;
  });
  try {
    for (const i of [0, 1]) slots.run(i, () => {
      fixture.slot(i);
      const page = web.detail(multi, 'spring', '<body></body>');
      const path = page.match(/\/web\/multi\/lobby\/[a-z0-9-]+\//)[0];
      const res = { writeHead(code) { assert.equal(code, 200); },
        end(data) { assert.equal(JSON.parse(data).both, true); } };
      web.respond(res, multi, path + 'state', false);
    });
    for (let i = 0; i < 200 && requests < 3; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(requests >= 3, 'complete two timing exchanges before creating the room');
  } finally {
    write.mock.restore();
    clock.mock.restore();
  }
}

async function check() {
  const { ready, create, call } = fixture;
  const h = worker(0), g = worker(1);
  const start = (i, room) => call(i, 'start', { multiStageId: 42, multiRoomId: room }).status;
  async function host(prepare) {
    ready();
    if (prepare) await prepare();
    const room = create(0).body.multiRoomId;
    assert.equal(await h('find'), 32760);
    assert.deepEqual(await h('join'), [], 'the game worker must see the HTTP reservation');
    return room;
  }
  const first = await host();
  assert.equal(start(0, first), 409);
  assert.equal(fixture.players[0].multiRoom.partyActor, 0, 'unstarted pair');
  assert.equal(create(1).body.multiRoomId, first);
  assert.equal(await g('find'), 0);
  assert.deepEqual(await g('join'), [[0, 2]]);
  assert.deepEqual(await g('repeat'), [], 'a reliable retry must not close the admitted guest');
  assert.equal(start(1, first), 200, 'guest admission crosses to HTTP');
  assert.deepEqual(await h('poll'), [[0, 1]]);
  assert.equal(start(0, first), 200, 'host admission crosses to HTTP');
  assert.deepEqual(fixture.players.map(p => p.multiRoom.partyActor), [1, 2]);
  for (const [actor, client] of [[1, h], [2, g]]) {
    const samples = await client('clock');
    assert.equal(samples.length, 1, 'report one clock sample when each party worker opens');
    const [{ line, sent }] = samples;
    assert.equal(line.split(' uptimeMs=')[0], `[party-clock] actor=${actor} room=${first} base=ticket`);
    assert.match(line, / uptimeMs=\d+ sentMs=\d+$/);
    assert.equal(Number(line.split(' sentMs=')[1]), sent);
  }
  console.log('PASS party worker clock uses the shared ticket and records the outgoing timestamp');
  async function event(client) {
    for (let i = 0; i < 200; i++) {
      const m = await client('event');
      if (m) return m;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('no movement from the other worker');
  }
}
check().finally(async () => {
  await Promise.all(workers.map(w => w.terminate()));
  fixture.close();
}).catch(e => { console.error(e); process.exitCode = 1; });
