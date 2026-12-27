'use strict';
const assert = require('node:assert/strict');
const { MessageChannel } = require('node:worker_threads');
const fs = require('node:fs');
const rules = require('./pvp-rules');
const routes = require('./routes-pvp');
const source = fs.readFileSync(require.resolve('./server'), 'utf8');
const start = source.indexOf('var arenaSeats =');
const end = source.indexOf('function keybladeSeries(', start);
assert.ok(start >= 0 && end > start);
const factory = source.slice(start, end);
let day = 14;
const event = { pvpId: 7, rankingId: 70, validHoldKeyblade: 1, holdKeyblade: [100],
  startTime: '2018-01-01 00:00:00', scoreStartReward: 1, scoreEndReward: 1 };
const reward = { scoreRewardId: 1, score: 100, validReward: 1, type: [3], id: [901], num: [2] };

// Execute the server's PvP factory with two synthetic saves and public decks.
function seat(id, arena, player = {}) {
  let disk;
  const name = 'Seat' + id;
  const publicName = { userId: id, nativeUserId: 1, userName: name, gender: id, comment: 'local-only' };
  const userData = {
    user: publicName, userPoint: { hp: 500 * id, maxHp: 500 * id, money: 900 + id, attack: 30 * id },
    userDetail: { level: id * 3, playTimezones: [id], pvpClass: 0, isPet: 0 },
    stageResumption: { resumptionStatus: 0, stageId: 0 }, medalResumption: { userShuffleSkills: [], resumptionStatus: 0 },
  };
  const deps = {
    player, savePlayer: () => { disk = JSON.stringify(player); },
    masterRows: n => ({ pvp: [event], pvpScoreReward: [reward] })[n] || [],
    realNow: () => day, clock: { dayIndex: d => d, weekIndex: d => Math.floor(d / 7) },
    serverTime: () => '2026-12-21', sessionRealMs: () => day, ret: () => ({ code: 0 }),
    ownedKeyblades: () => [{ userKeybladeId: 5, keybladeId: 100 }], pvpOpponentCtx: null,
    routesPvp: ctx => routes({ ...ctx, storyDate: () => '2020-01-01', ownedSeries: () => new Set([100]),
      fakeWeek: () => ({ start: 0, end: 1 }), seriesOf: x => x, petOn: () => true, petBaseSlot: () => 0, vipActive: () => false, slots: () => 3,
      deckMedals: () => [11, 12, 13].map(userMedalId => ({ userMedalId, attack: 1 })),
      normalDeck: () => [11], clearBody: () => ({}), missionCount: () => player.count = (player.count || 0) + 1,
      addPresent: () => player.prizes = (player.prizes || 0) + 1,
      playerSnapshot: () => ({
        element: { supportUserId: 1, userName: name, hidden: true }, userData,
        guiltBurstLv: id, userKeyblades: ctx.ownedKeyblades(),
        userMedals: [11, 12, 13].map(userMedalId => ({ userMedalId, medalId: id * 100 + userMedalId })),
        power: { 13: { attack: 40, defense: 10 }, 12: { attack: 100 * id, defense: 51 } }, userAvatar: { gender: id }, emblemIds: [],
      }),
    }),
    require: key => key === './hosted-pvp'
      ? data => require(key)(data, { arena, id }) : require(key),
  };
  const api = new Function(...Object.keys(deps), factory + 'return pvp();')(...Object.values(deps));
  const call = (path, body) => api.respond(path, body ? 'POST' : 'GET', body).body;
  return { call, saved: () => JSON.parse(disk), player };
}
function match(a, b, peer) {
  const cards = a.call('/pvp/vs_list').vsUsers;
  assert.equal(cards.length, 3);
  const card = cards.find(x => x.supportUser.userName === 'Seat' + peer);
  assert.ok(card, 'hosted panel must list the other saved team');
  assert.equal(card.attackAverage, peer * 100);
  assert.equal(card.supportUser.hidden, undefined);
  assert.equal(card.supportUser.userMedal.medalId, peer * 100 + 12);
  const start = a.call('/pvp/start', { vsUserId: card.supportUser.supportUserId }).pvp;
  assert.equal(start.userData.user.userId, peer);
  assert.equal(start.userMedals[0].medalId, peer * 100 + 12);
  assert.equal(start.userDecks[0].deckMedals[0], start.userMedals[0].userMedalId);
  const team = start.userDecks[0];
  const resolve = n => n && start.userMedals.find(m => m.userMedalId === n).medalId;
  assert.equal(resolve(team.petBaseSlotMedal), peer * 100 + 13);
  assert.deepEqual(team.deckMedals.map(resolve), [peer * 100 + 12, peer * 100 + 11, 0]);
  const data = start.userData;
  const template = a.call('/ranking/pvp').pvpRanking.rankingDatas.find(x => x.userData.user.userId === peer);
  assert.deepEqual(Object.keys(data.userPoint), ['hp', 'maxHp', 'money', 'attack']);
  assert.equal(data.userPoint.hp, 500 * peer);
  assert.equal(data.userPoint.money, 900 + 3 - peer);
  assert.equal(data.userDetail.level, peer * 3);
  assert.equal(data.user.gender, peer);
  assert.deepEqual(data.medalResumption, { userShuffleSkills: [], resumptionStatus: 0 });
  assert.equal(data.stageResumption.stageId, 0);
  assert.deepEqual(template.userData.user, data.user);
  assert.equal(template.userData.userDetail.level, peer * 3);
  assert.equal(template.userData.userDetail.pvpClass, 1);
  assert.deepEqual(template.userData.userDetail.playTimezones, [3 - peer]);
  const published = JSON.stringify(b.saved().pvp.arena);
  assert.ok(!published.includes('local-only'));
  assert.ok(!published.includes('playTimezones'));
  assert.ok(!published.includes('Resumption'));
  const before = b.saved();
  const result = a.call('/pvp/clear', { resultType: 1 });
  assert.equal(result.userPvpRanking.point, 100);
  assert.deepEqual(a.call('/pvp/clear', { resultType: 1 }).userPvpRanking, result.userPvpRanking);
  assert.deepEqual(b.saved(), before);
  assert.equal(a.saved().count, 1);
  assert.equal(a.saved().prizes, 1);
  assert.equal(a.saved().pvp.days[day], 1);
}
