'use strict';
const { DatabaseSync } = require('node:sqlite');
const { serialize, deserialize } = require('node:v8');
const { routeMulti } = require('./multi');
const { makeScopedMulti } = require('./union-cross-composition');
const makePvp = require('./routes-pvp');
const {addPlayerPresent} = require('./present-box');
const {grantCrossCoins} = require('./cross-coins');
const { createSharedLadder } = require('./pvp-rules');

function openGameplay(file, { multiContext, pvpContext, beforeAward = () => {}, coopNow, waitingTtlMs, initialMultiPoint = () => 0, beforeCommit = () => {}, composeMulti = makeScopedMulti }) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS gameplay(id INTEGER PRIMARY KEY CHECK(id=1), state BLOB NOT NULL)');
  const read = db.prepare('SELECT state FROM gameplay WHERE id=1');
  const write = db.prepare('INSERT INTO gameplay VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state');
  const init = () => ({schema: 1, players: new Map(), coop: {sequence: 0, rooms: new Map(), active: new Map()}, ladder: new Map()});
  return {
    close: () => db.close(),
    dispatch(identity, path, method = 'GET', body = {}) {
      // Identity is resolved by the trusted caller, not by a field in the gameplay payload.
      if (!Number.isSafeInteger(identity) || identity <= 0) throw new Error('Invalid request context');
      db.exec('BEGIN IMMEDIATE');
      try {
        const blob = read.get()?.state;
        const s = blob ? deserialize(blob) : init();
        if (s.schema !== 1) throw new Error('Unknown store schema');
        if (!s.players.has(identity)) {
          const balance = initialMultiPoint(identity);
          if (!Number.isSafeInteger(balance) || balance < 0) throw new Error('Invalid fixture Cross Coin balance');
          s.players.set(identity, {multiPoint: balance, items: [], missions: {}, sequence: 0, pvpReceipts: new Map(), pending: null});
        }
        const p = s.players.get(identity);
        const addMission = (kind, n) => { p.missions[kind] = (p.missions[kind] || 0) + n; };
        const persist = () => {}; // legacy callbacks are staged in this single transaction
        const awardItem = (item) => { beforeAward(identity, item); p.items.push(item); };
        const multiKind = routeMulti(path, {coop:true});
        let out;
        if (multiKind) {
          const api = composeMulti({
            identity, player: p, roomState: s.coop, roomOptions: {now:coopNow, waitingTtlMs},
            context: {...multiContext(identity, p), send: (_, status, body) => ({status, body})},
            savePlayer: persist,
            settleCoopClear: (r) => {
              for (const item of r.items) awardItem(item);
              beforeAward(identity, {type: 'cross-coins', amount: r.coins});
              grantCrossCoins(p, r.coins);
              addMission('union',1);
              return {...r, balance: p.multiPoint};
            },
          });
          out = api.respond(multiKind, {}, body);
        }
        if (!out || (out.status >= 400 && out.body?.error !== 'Expired PvP battle receipt')) { db.exec('ROLLBACK'); return out; }
        beforeCommit({identity, path, response: structuredClone(out)});
        write.run(serialize(s));
        db.exec('COMMIT');
        return out;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    inspect() { const row = read.get(); return row ? deserialize(row.state) : init(); },
  };
}
module.exports = {openGameplay};
