'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openGameplay } = require('./gameplay-boundary');
const { pvpDeckId } = require('./pvp-rules');
const phases = ['initial', 'first-viewer', 'reopen'];
if (!process.argv[2]) {
  const dir = mkdtempSync(join(tmpdir(), 'rx-combined-'));
  try {
    for (const count of [9, 10, 11]) {
      for (const phase of phases) {
        const r = spawnSync(process.execPath, [__filename, phase, join(dir, count + '.sqlite'), count], {stdio: 'inherit'});
        assert.equal(r.status, 0, count + ' ' + phase);
      }
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
  console.log('PASS combined co-op and Parade at sparse, exact and dense cutoffs across restarts');
  process.exit(0);
}
const [, , phase, database, countText] = process.argv;
const count = Number(countText);
const day = phase === 'initial' ? 14 : 21;
const table = {
  pvp: [{pvpId: 7, rankingId: 70, startTime: '2018-01-01 00:00:00', validHoldKeyblade: 1, holdKeyblade: [100]}],
  rankingReward: [{rankingRewardId: 31, startRank: 1, endRank: 1000}, {rankingRewardId: 32, startRank: 1001, endRank: 100000}],
  rankingPvp: [{rankingId: 70, pvpStartRank: [31], pvpEndRank: [32]}],
};
let roomClock = 1000;
const multiRows={multi:[{multiId:5,stageStartId:[42],stageEndId:[42],weight:[1]}],
  multiStage:[{multiStageId:42,validTimemission:1,timemissionStartId:[7],timemissionEndId:[7],clearmissionRewardType:32,clearmissionItemNum:3}],
  multiTimemission:[{timemissionId:7,rewardType:32,itemNum:7}]};
const g = openGameplay(database, {initialMultiPoint:id=>100*id, coopNow:()=>roomClock,
  multiContext:(_,p)=>({ret:()=>({code:0}), serverTime:()=> '2000-01-01', masterRows:k=>multiRows[k]||[],
     userPointData:()=>({multiPoint:p.multiPoint}),rnd:()=>0}),
  pvpContext: id => ({
  masterRows: name => table[name] || [], realNow: () => day, clock: {dayIndex: d => d, weekIndex: d => Math.floor(d / 7)},
  serverTime: () => '2026-12-21', storyDate: () => '2020-01-01', ownedSeries: () => new Set([100]), seriesOf: x => x,
  ret: () => ({code: 0}), petOn: () => false, ownedKeyblades: () => [{userKeybladeId: id + 10, keybladeId: 100}],
  deckMedals: () => [{userMedalId: 11, attack: id * 100}], normalDeck: () => [11], slots: () => 1, clearBody: () => ({}),
  playerSnapshot: () => ({
    element: {supportUserId: id, userName: 'Medalist ' + id},
    userData: {user: {userId: id, userName: 'Medalist ' + id}, userDetail: {}}, guiltBurstLv: 2,
    userKeyblades: [{userKeybladeId: id + 10, keybladeId: 100}],
    userMedals: [{userMedalId: 11, medalId: 800 + id}], power: {11: {attack: id * 100, defense: id}}, userAvatar: {avatarMark: id}, emblemIds: [],
  }),
})});
const call = (id, path, body) => {
  const result = g.dispatch(id, path, body === undefined ? 'GET' : 'POST', body);
  assert.equal(result.status, 200);
  return result.body;
};
const room = (id) => ({multiRoomId:id,multiStageId:42});
const assertCoins = (host, guest) => {
  const p=g.inspect().players;
  assert.equal(p.get(1).multiPoint,host);
  assert.equal(p.get(2).multiPoint,guest);
};
const parade = id => call(id, '/ranking/pvpParade').pvpParade;
const empty = {pvpClass: 1, rankingPvpTopRanker: []};
function assertPreviousParade(id) {
  const response = parade(id);
  if (count === 9) return assert.deepEqual(response, empty);
  assert.equal(response.pvpClass, 1);
  const rows = response.rankingPvpTopRanker;
  assert.equal(rows.length, 10);
  assert.deepEqual(rows.map(x => x.rank), [1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(rows.map(x => x.userData.user.userId), [2,1,3,4,5,6,7,8,9,10]);
  assert.deepEqual(rows.map(x => x.point), [100,10,10,10,10,10,10,10,10,10]);
  for (const x of rows) {
    const owner = x.userData.user.userId;
    assert.deepEqual(Object.keys(x), ['userData','userKeyblade','userAvatar','rank','point']);
    assert.deepEqual(Object.keys(x.userData), ['user']);
    assert.equal(x.userData.user.userName, 'Medalist ' + owner);
    assert.deepEqual(x.userAvatar, {avatarMark: owner});
    assert.equal(x.userKeyblade.userKeybladeId, 10 + owner);
  }
}
