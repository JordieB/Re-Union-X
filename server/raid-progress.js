'use strict';
// Time status 4 shows the victory by another Party member (raid.md, bench observations).
const PARTY_WIN = 4;
const fight = require('./raid-fight');

function enter(session, row, state, now) {
  const { id, key } = session;
  const { boss, people } = row;
  row.characters[id] = key;
  const person = people[id] ||= { user: session.user(), damage: 0 };
  person.playing = true;
  fight.startFight(boss, now);
  state.attempt = { raidId: boss.raidId, parts: boss.parts.map(({ hp, downAt }) => ({ hp, downAt })) };
}

function top(row) {
  const order = Object.keys(row.people);
  return Number(order.sort((a, b) => (row.people[b].main || 0) - (row.people[a].main || 0) ||
    row.people[a].reached - row.people[b].reached)[0]);
}

// Convert the individual's final HP into a delta against the exact snapshot
// served to them. A recovered point belongs to a new generation.
function finish(row, id, attempt, parts, now) {
  const { boss, people } = row;
  const person = people[id];
  person.playing = false;
  const changes = [];
  boss.parts.forEach((part, index) => {
    const sent = parts.find(p => Number(p.partsId) === part.partsId) ||
      parts.find(p => Number(p.raidEnemyId) === part.raidEnemyId);
    const before = attempt.parts[index];
    if (!sent || !before || !Number.isSafeInteger(Number(sent.hp))) return;
    const damage = Math.max(0, before.hp - Number(sent.hp));
    if (!damage) return;
    if (part.downAt !== before.downAt && !row.won) return;
    const applied = row.won ? damage : Math.min(part.hp, damage);
    if (!index && applied) {
      person.main = (person.main || 0) + applied;
      person.reached = row.turn = (row.turn || 0) + 1;
    }
    person.damage += applied;
    if (applied && !row.won) changes.push({ partsId: part.partsId, hp: part.hp - applied });
  });
  if (row.won) return { victory: true, allPoints: row.all, raidTimeStatus: PARTY_WIN };
  const result = fight.clearFight(boss, changes, now);
  if (result.victory && !row.won) {
    row.won = now;
    row.mvp = top(row);
    row.all = result.allPoints;
  }
  return result;
}
module.exports = { enter, finish, top };
