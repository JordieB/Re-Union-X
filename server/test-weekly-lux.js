'use strict';
const assert = require('node:assert/strict');
const { MessageChannel } = require('node:worker_threads');
const open = require('./weekly-lux');
const { safe } = require('./hosted-record');
assert.equal(open(() => {}), null);
const { port1, port2 } = new MessageChannel(), lines = [];
const print = line => lines.push(line);
const player = (userId, lux) => ({ current: { period: 20, lux }, row: { userData: { user: { userId } } } });
let second = player(2, 7);
try {
  const a = open(() => player(1, 3), { port: port1, id: 1, print });
  const b = open(() => second, { port: port2, id: 2, print });
  a.publish(); b.publish();
  assert.deepEqual(a.view('profile', 20), { lux: 3, rank: 2 });
  assert.equal(b.view('own', 21).lastRank, 1);
  assert.equal(a.view('top', 22).lastRank, 0);
  assert.deepEqual(a.view('border', 20).rankingDatas, []);
  for (const lux of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    second = player(2, lux);
    b.publish();
    assert.deepEqual(a.view('top', 20).rankingDatas.map(r => r.lux), [3]);
    assert.deepEqual(b.view('profile', 20), { lux: 0, rank: 0 });
  }
  const contributor = (id, unions) => ({
    ...player(id, 5), current: { period: 20, lux: 5, unions },
  });
  assert.deepEqual(a.parade(20), []);
  second = contributor(2, { 1: 5, 2: 5 });
  b.publish();
  const tied = a.parade(20);
  assert.deepEqual(tied.map(r => [r.unionId, r.lux, r.rank]),
    [[1, 5, 1], [2, 5, 1], [3, 0, 3], [4, 0, 3], [5, 0, 3]]);
  assert.deepEqual(b.parade(20), tied);
  assert.deepEqual(a.parade(21), []);
  const thirdView = open(() => contributor(1, { 2: 5 }), { port: port1, id: 1, print });
  thirdView.publish();
  assert.deepEqual(b.parade(20).slice(0, 2), [{ unionId: 2, lux: 10, rank: 1 }, { unionId: 1, lux: 5, rank: 2 }]);
  b.view('weekly', 20);
  assert.ok(lines.includes('[union-lux] current slot=1 week=20 rows=2:10:1,1:5:2,3:0:3,4:0:3,5:0:3'));
  const scores = { 800: { last: 3, bestAt: '2018-04-01T11:00:00Z' } };
  const post = (id, port, scores) => open(() => ({
    colosseum: { scores, row: player(id, 1).row },
  }), { id, port, print });
  const left = post(1, port1, scores), right = post(2, port2, structuredClone(scores));
  left.publish(); right.publish();
  assert.equal(left.colosseum(800, 'top').rank, 1, 'same timestamp uses ID');
  assert.equal(right.colosseum(800, 'own').rank, 2);
  scores[800].bestAt = null;
  left.publish();
  assert.equal(right.colosseum(800, 'tile').rank, 1, 'missing arrival sorts last');
  assert.deepEqual(left.colosseum(900, 'list').rows, []);
  assert.ok(lines.every(safe));
  assert.ok(!safe(lines[0] + ' extra'));
  assert.ok(!safe(lines[0].replace('profile', 'unknown')));
  console.log('PASS weekly eligibility, previous period, expiry, solo fallback and receipt filtering');
} finally { port1.close(); port2.close(); }
