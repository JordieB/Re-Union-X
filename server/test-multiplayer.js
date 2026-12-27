// Run from the repository root with node server/test-multiplayer.js.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');

// Keep separate processes for the game clock, route singletons and worker hooks.
const unit = [
  'multi-routes', 'multi-clear', 'multi-schedule', 'multi-boards', 'multi-pages', 'multi-talk',
  'pvp-rules', 'pvp-opponents', 'pvp-preremove', 'pvp-routes', 'party-term',
  'party-discovery', 'party-membership', 'party-pair-view', 'party-lobby', 'party-panel',
  'party-ui', 'party-window', 'party-clock', 'party-pacing', 'party-contention', 'party-worker',
  'party-waiting', 'native-stage', 'party-lux', 'weekly-lux',
  'hosted-bridge', 'hosted-calendar', 'hosted-cli', 'hosted-dispatch', 'hosted-frames',
  'hosted-game', 'hosted-listen', 'hosted-profiles', 'hosted-pvp', 'quest-support',
  'cross-coins', 'weekly', 'combined', 'waiting', 'gameplay-boundary', 'stock-coop-composition',
  'interrupted-clear',
];
const local = [
  'hosted-loopback', 'hosted-ingress', 'hosted-client', 'hosted-link', 'hosted-player',
  'hosted-start', 'hosted-ready', 'hosted-joins', 'hosted-recovery', 'embedded-services',
];
const tables = [
  'multi-clock', 'pvp-ctx', 'pvp-missions', 'skip', 'stage-retries', 'paired-clear',
  'paired-drops', 'quest-loans', 'character-progress', 'paired-settlement', 'party-processes', 'party-details',
];

function run(names, cwd) {
  for (const name of names) {
    const file = 'test-' + name + '.js';
    console.log('Running', file);
    const dir = fs.mkdtempSync(path.join(cwd, 'case-'));
    const env = {
      PATH: process.env.PATH, TMPDIR: dir, TEMP: dir, TMP: dir, HOME: dir, USERPROFILE: dir,
      KHUX_SAVE: path.join(dir, 'player.json'), KHUX_LOG_DIR: path.join(dir, 'logs'),
    };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    execFileSync(process.execPath, [file], { cwd, env, stdio: 'inherit', timeout: 60000 });
  }
}

// A server instance resolves its fixtures beside the JavaScript. Recreate just
// that layout, even when this checkout also contains real profiles and logs.
function copy(relative, target) {
  const source = path.join(__dirname, relative);
  if (!fs.lstatSync(source).isFile()) throw Error('Expected a regular file at ' + relative);
  fs.copyFileSync(source, path.join(target, relative));
}

function installTables(target) {
  const files = [
    'multi_events', 'multi_boards', 'multi_poi', 'special', 'boosters', 'gacha_catalog', 'stage_poi',
  ].map(name => 'game_data/' + name + '.json');
  const schema = require('../recon/out/master_types_ww431.json');
  for (const table of Object.keys(schema)) files.push('master_data/' + table + '.json');
  const missing = files.filter(file => !fs.existsSync(path.join(__dirname, file)));
  if (missing.length) throw Error('Incomplete game tables. Missing ' + missing.join(', '));
  for (const dir of ['game_data', 'master_data']) fs.mkdirSync(path.join(target, dir));
  for (const file of files) copy(file, target);
}
