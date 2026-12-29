'use strict';
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

function read(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { raids: {}, profiles: {}, sequence: 0 };
  }
}

// Prepare the worker's own profile before publishing the new encounter. The
// atomic journal rename commits both. Finish any interrupted rename before
// either server loads a character, even if the next run uses fresh Party files.
function recover(file, profiles) {
  const state = read(file);
  if (!state.pending) return;
  const { id, receipt } = state.pending;
  const target = profiles[id - 1], prepared = target + '.raid-next';
  if (!fs.existsSync(prepared)) return;
  if (read(prepared).raid?.receipt !== receipt) return; // never install an uncommitted draft
  fs.renameSync(prepared, target);
}

function hosted(profiles) {
  const file = profiles[0] + '.raids.json';
  recover(file, profiles);
  return { file, run: randomUUID(), lock: new Int32Array(new SharedArrayBuffer(4)) };
}

// Only the two synchronous web workers enter this section. No network
// operations or callbacks to the other player are needed while holding it.
function update({ file, lock, id, save }, player, action) {
  const until = Date.now() + 5000;
  while (Atomics.compareExchange(lock, 0, 0, id) !== 0) {
    const left = until - Date.now();
    if (left <= 0) throw Error('Raid update timed out');
    Atomics.wait(lock, 0, Atomics.load(lock, 0), Math.min(left, 50));
  }
  try {
    const state = read(file);
    delete state.pending;
    const previous = JSON.stringify(state);
    const result = action(state);
    if (previous === JSON.stringify(state)) return result;
    if (save) {
      const receipt = randomUUID();
      player.raid.receipt = receipt;
      fs.writeFileSync(save + '.raid-next', JSON.stringify(player), { mode: 0o600 });
      state.pending = { id, receipt };
    }
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    if (save) fs.renameSync(save + '.raid-next', save);
    return result;
  } finally {
    Atomics.store(lock, 0, 0);
    Atomics.notify(lock, 0);
  }
}
module.exports = { hosted, update };
