const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const waiting = require('./party-waiting');
const photon = require('./photon');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'party-waiting-'));
const env = { directory: dir, slot: '0' };
const host = { generation: 'synthetic-generation', party: { partyId: 1 } };
const prop = Buffer.from([0x68, 0, 0]);
function packet(type, payload = Buffer.alloc(0), seq = 1) {
  const datagram = Buffer.alloc(24 + payload.length);
  datagram[3] = 1;
  datagram[12] = type;
  datagram[13] = 0;
  datagram[14] = 1;
  datagram.writeUInt32BE(12 + payload.length, 16);
  datagram.writeUInt32BE(seq, 20);
  payload.copy(datagram, 24);
  return datagram;
}
function messages(sent, decode = photon.decodeMessage) {
  const out = [], fragments = new Map();
  for (const datagram of sent) {
    let offset = 12;
    for (let n = 0; n < datagram[3]; n++) {
      const size = datagram.readUInt32BE(offset + 4);
      const body = datagram.subarray(offset + 12, offset + size);
      if (datagram[offset] === 6) out.push(decode(body));
      if (datagram[offset] === 7) out.push(decode(body.subarray(4)));
      if (datagram[offset] === 8) {
        const start = body.readUInt32BE(0), count = body.readUInt32BE(4);
        const number = body.readUInt32BE(8), total = body.readUInt32BE(12);
        const at = body.readUInt32BE(16);
        let fragment = fragments.get(start);
        if (!fragment) {
          fragment = { data: Buffer.alloc(total), seen: new Set() };
          fragments.set(start, fragment);
        }
        body.subarray(20).copy(fragment.data, at);
        fragment.seen.add(number);
        if (fragment.seen.size === count) {
          out.push(decode(fragment.data));
          fragments.delete(start);
        }
      }
      offset += size;
    }
  }
  return out;
}
// Build 223 needs a typed integer array for the pair. The server decoder accepts
// both encodings, so inspect parameters 252 and 254 together on the actual wire.
function checkJoinWire(...peers) {
  const paired = peers.length === 2;
  const list = paired ? [0x79, 0, 2, 0x69, 0, 0, 0, 1, 0, 0, 0, 2] : [0x6e, 0, 0, 0, 1, 0, 0, 0, 1];
  const suffix = id => Buffer.from([252, ...list, 254, 0x69, 0, 0, 0, id]).toString('hex');
  const expected = [[['f303e2', suffix(1)], ['f304ff', suffix(1)]]];
  if (paired) {
    expected[0].push(['f304ff', suffix(2)]);
    expected.push([['f303e2', suffix(2)], ['f304ff', suffix(2)]]);
  }
  const wire = b => [b.subarray(0, 3).toString('hex'), b.subarray(b.lastIndexOf(252)).toString('hex')];
  const actual = peers.map(peer => messages(peer.sent, wire));
  assert.deepEqual(actual, expected, 'JoinGame and every Join must carry the actor list followed by the actor number');
}
function fragmentSequences(sent) {
  return sent.flatMap((datagram) => {
    const seqs = [];
    let offset = 12;
    for (let n = 0; n < datagram[3]; n++) {
      if (datagram[offset] === 8) seqs.push(datagram.readUInt32BE(offset + 8));
      offset += datagram.readUInt32BE(offset + 4);
    }
    return seqs;
  });
}
function peerHandler(slot) {
  process.env.KHUX_PARTY_SLOT = slot;
  const sent = [], logs = [];
  const handler = photon.createHandler((...parts) => logs.push(parts.join(' ')), (data) => sent.push(data));
  const rinfo = { address: '127.0.0.1', port: slot === '0' ? 5100 : 5101 };
  handler.onMessage(packet(2, Buffer.alloc(2)), rinfo);
  handler.peers.values().next().value.role = 'game';
  sent.length = 0;
  return { handler, sent, logs, rinfo };
}
