const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const route = require.resolve('./routes-party-ranking');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'party-membership-'));
const hostApi = require(route);
delete require.cache[require.resolve(route)];
const guestApi = require(route);
const host = { name: 'Same Name', unionId: 1 };
const guest = { name: 'Same Name', unionId: 1 };

function call(api, player, slot, url, body = {}) {
  const res = {};
  const kind = api.routePartyRanking(url);
  assert.ok(kind, `${url} is routed`);
  api.respondPartyRanking({
    player, partyDiscovery: { directory, slot },
    send: (r, status, data) => { r.status = status; r.data = data; },
    ret: () => ({ code: 0 }), serverTime: () => '2026-12-22 05:00:00',
    realNow: () => Date.now(), outTime: () => '2026-12-22 05:00:00',
    savePlayer: () => {}, addPresent: () => {},
    selfElement: () => ({ supportUserId: slot === '1' ? 2 : 1, userName: player.name, unionId: player.unionId,
      partyId: 1, userMedal: {}, userSkills: [], userAvatar: {} }),
    keyblade: () => ({}), weeklyLux: () => 0, lastStoryQuest: () => 0,
  }, res, kind, url, body);
  assert.equal(res.status, 200);
  return res.data;
}

try {
  assert.equal(call(guestApi, guest, '1', '/party/login').userParty.userId, 2);
  const ownParty = call(guestApi, guest, '1', '/party/create', { name: 'Guest Own Party' });
  assert.equal(ownParty.userParty.userId, 2);
  assert.equal(ownParty.party.leaderUserId, 2);
  assert.equal(call(guestApi, guest, '1', '/party/login').partyLeader.supportUserId, 2);
  // The shared room has fixed roles. A slot 1 solo Party cannot accept slot 0 as guest.
  for (const agreeType of [0, 1]) {
    call(guestApi, guest, '1', '/party/update', { agreeType });
    const reverse = call(hostApi, host, '0', '/party/application/160310',
      { partyId: ownParty.party.partyId });
    assert.notEqual(reverse.partyApplicant?.userId, ownParty.party.leaderUserId,
      'the applicant and leader cannot share a player ID');
    assert.equal(reverse.failedStatus, 1);
    assert.equal(reverse.userParty.userId, 1);
    assert.equal(reverse.userParty.isJoin, 0);
    assert.equal(call(hostApi, host, '0', '/party/search/active').partyList.length, 0);
    assert.equal(call(guestApi, guest, '1', '/party/applicant/list').partyApplicants.length, 0);
    for (const kind of ['request', 'approval'])
      assert.equal(fs.existsSync(path.join(directory, `party-${kind}-0.json`)), false);
  }
  assert.equal(call(guestApi, guest, '1', '/party/leave').userParty.userId, 2);
  assert.equal(call(guestApi, guest, '2', '/party/application/160310', { partyId: 1 }).failedStatus, 1);
  call(hostApi, host, '0', '/party/create', { name: 'Two Save Party' });
  assert.equal(call(hostApi, host, '0', '/party/applicant/agree', { partyApplicantId: 1 }).failedStatus, 1);
  const listing = call(guestApi, guest, '1', '/party/search/active').partyList;
  assert.equal(listing.length, 1);
  assert.equal(call(guestApi, guest, '1', '/party/login').userParty.partyId, 0);
  const roster = partyId => call(guestApi, guest, '1', '/party/member/list', { partyId });
  const unjoined = call(guestApi, guest, '1', '/party/member/list', { getDetail: 1 });
  assert.deepEqual(unjoined.partyUserList, []);
  const beforePreview = JSON.stringify(guest);
  const snapshot = () => fs.readdirSync(directory).sort().map(file => fs.readFileSync(path.join(directory, file), 'utf8'));
  const files = snapshot();
  for (const id of [1, '1']) {
    const preview = roster(id);
    assert.deepEqual(preview.partyUserList, [listing[0].partyLeader], 'unjoined portrait needs the published leader');
    assert.deepEqual(preview.party, listing[0].party);
    assert.deepEqual(preview.userParty, unjoined.userParty);
  }
  assert.equal(JSON.stringify(guest), beforePreview);
  assert.deepEqual(snapshot(), files);
  for (const id of [undefined, null, 0, 2, '01', '1 ', true, [1], {}]) assert.deepEqual(roster(id), unjoined);
  assert.deepEqual(call(guestApi, guest, '1', '/party/login').userParty, unjoined.userParty);
  guest.unionId = 2;
  assert.deepEqual(roster(1).partyUserList, []);
  assert.equal(call(guestApi, guest, '1', '/party/application/160310', { partyId: 1 }).failedStatus, 1);
  guest.unionId = 1;
  assert.equal(call(guestApi, guest, '1', '/party/application/160310', { partyId: 2 }).failedStatus, 1);
  const applied = call(guestApi, guest, '1', '/party/application/160310', { partyId: listing[0].party.partyId });
  assert.equal(applied.failedStatus, 0);
  assert.equal(applied.userParty.partyId, 0);
  assert.equal(applied.partyApplicant.userId, 2);
  assert.equal(applied.partyApplicant.supportUserId, applied.userParty.userId);
  assert.notEqual(applied.partyApplicant.userId, listing[0].party.leaderUserId);
  const applicantId = applied.partyApplicant.partyApplicantId;
  assert.equal(call(guestApi, guest, '1', '/party/application/160310', { partyId: 1 }).failedStatus, 0);
  assert.equal(call(hostApi, host, '0', '/party/applicant/agree', { partyApplicantId: applicantId + 1 }).failedStatus, 1);
  assert.equal(call(guestApi, guest, '1', '/party/application/list').partyApplicants.length, 1);
  assert.equal(call(hostApi, host, '0', '/party/applicant/list').partyApplicants.length, 1);
  assert.equal(call(guestApi, guest, '1', '/party/login').userParty.partyId, 0);
} finally { fs.rmSync(directory, { recursive: true, force: true }); }
