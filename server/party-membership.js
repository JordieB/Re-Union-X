const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomInt } = require('node:crypto');
function config(deps) {
  const directory = deps.partyDiscovery?.directory || process.env.KHUX_PARTY_DIR;
  const slot = deps.partyDiscovery?.slot ?? process.env.KHUX_PARTY_SLOT;
  return directory && (slot === '0' || slot === '1') ? { directory, slot, other: slot === '0' ? '1' : '0' } : null;
}
function read(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(value), { flag: 'wx' }); fs.renameSync(tmp, file); }
  finally { try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}
function paths(c) {
  return { self: path.join(c.directory, `party-${c.slot}.json`),
    host: path.join(c.directory, `party-${c.other}.json`),
    request: path.join(c.directory, `party-request-${c.slot}.json`),
    approval: path.join(c.directory, `party-approval-${c.slot}.json`),
    otherRequest: path.join(c.directory, `party-request-${c.other}.json`),
    otherApproval: path.join(c.directory, `party-approval-${c.other}.json`) };
}
function state(deps) {
  const c = config(deps);
  if (!c) return null;
  const p = paths(c);
  const own = read(p.self), host = read(p.host);
  const competing = c.slot === '0' ? host : own;
  const approval = read(p.approval);
  // Ignore any reverse applications written before the fixed roles were enforced.
  const request = c.slot === '0' ? read(p.otherRequest) : null;
  const ownRequest = c.slot === '1' ? read(p.request) : null;
  const joined = !deps.player.party && !competing && host?.generation && approval?.generation === host.generation &&
    approval.hostSlot === c.other && ownRequest?.generation === host.generation;
  if (request) request.user = normalize(request.user);
  if (ownRequest) ownRequest.user = normalize(ownRequest.user);
  return { c, p, own, host, competing, joined: !!joined, request, ownRequest,
    approval: read(p.otherApproval) };
}
function applicant(deps, now) {
  return { ...deps.selfElement(now, 1), userId: 2, supportUserId: 2,
    applicationDate: now, applicantDate: now, agreeDate: now, partyApplicantId: 1,
    status: 0, message: '',
    userKeyblade: deps.keyblade?.() || {}, userRanking: { lux: deps.weeklyLux?.() || 0, rank: 0 },
    lastStageId: deps.lastStoryQuest?.() || 0, comment: deps.player.comment || '', linkPlatformId: '',
    userColosseumRanking: 0, userPvpRanking: 0, raidHelpNumber: 0 };
}
function normalize(user) {
  if (!user) return user;
  const date = user.applicationDate || user.applicantDate;
  return { ...user, applicationDate: date, applicantDate: date,
    agreeDate: user.agreeDate || date, partyApplicantId: user.partyApplicantId || 1,
    status: user.status || 0 };
}
