const { expect } = require("node:assert"); const assert = require("node:assert");
const { ethers, network } = require("hardhat"); const B = require("../lib/ballot");
const rej = async (p, m) => { try { await p; } catch (e) { assert.match(e.message, m); return; } assert.fail("expected revert " + m); };
const at = async (t) => { await network.provider.send("evm_setNextBlockTimestamp", [t]); await network.provider.send("evm_mine"); };
const now = async () => (await ethers.provider.getBlock("latest")).timestamp;
const D = (s) => ethers.sha256(ethers.toUtf8Bytes(s));
async function proto(n = 8) {
  const s = await ethers.getSigners(), c = await (await ethers.getContractFactory("Election")).deploy();
  await c.addCandidate("Candidate A"); await c.addCandidate("Candidate B");
  for (let i = 1; i <= n; i++) await c.registerVoter(s[i].address);
  const t = await now(); await c.setVotingPeriod(t + 100, t + 1000); return { s, c, t };
}
async function sealed(n = 8, m = 2) {
  const s = await ethers.getSigners(), t = await now();
  const c = await (await ethers.getContractFactory("SealedElection")).deploy(t + 100, t + 1000, m, D("key"));
  await c.registerVoters(s.slice(1, n + 1).map((x) => x.address)); return { s, c, t };
}
describe("Prototype contract (Election.sol)", () => {
  it("P1 rejects double voting", async () => { const { s, c, t } = await proto(); await at(t + 101); await c.connect(s[1]).castVote(1, D("a")); await rej(c.connect(s[1]).castVote(2, D("b")), /already voted/); });
  it("P2 rejects an unregistered address", async () => { const { s, c, t } = await proto(); await at(t + 101); await rej(c.connect(s[20]).castVote(1, D("a")), /not registered/); });
  it("P3 rejects votes outside the window", async () => { const { s, c, t } = await proto(); await rej(c.connect(s[1]).castVote(1, D("a")), /not started/); await at(t + 1001); await rej(c.connect(s[1]).castVote(1, D("a")), /ended/); });
  it("P4 LEAK: an observer links every address to its candidate", async () => { const { s, c, t } = await proto(); await at(t + 101); const truth = [1, 2, 2, 1, 1, 2, 1, 2]; for (let i = 0; i < 8; i++) await c.connect(s[i + 1]).castVote(truth[i], D("x" + i)); const ev = await c.queryFilter("VoteCast"); assert.deepEqual(ev.map((e) => Number(e.args.candidateId)), truth); assert.deepEqual(ev.map((e) => e.args.voter), s.slice(1, 9).map((x) => x.address)); });
  it("P5 LEAK: the running tally is readable while voting is open", async () => { const { s, c, t } = await proto(); await at(t + 101); await c.connect(s[1]).castVote(2, D("a")); const r = await c.tally(); assert.deepEqual(r.counts.map(Number), [0, 1]); });
  it("P6 ABUSE: the owner can register extra addresses during voting", async () => { const { s, c, t } = await proto(); await at(t + 101); await c.registerVoter(s[30].address); await c.connect(s[30]).castVote(1, D("z")); assert.equal(Number((await c.tally()).counts[0]), 1); });
  it("P7 ABUSE: the owner can pause voting", async () => { const { s, c, t } = await proto(); await at(t + 101); await c.pause(); await rej(c.connect(s[1]).castVote(1, D("a")), /paused/i); });
  it("P8 GAP: the contract accepts a hash unrelated to any ballot", async () => { const { s, c, t } = await proto(); await at(t + 101); await c.connect(s[1]).castVote(1, D("no such file")); assert.equal(await c.voteHashes(s[1].address), D("no such file")); });
});
describe("Sealed-ballot contract (SealedElection.sol)", () => {
  it("S1 counts one ballot per voter; a second replaces the first", async () => { const { s, c, t } = await sealed(); await at(t + 101); await c.connect(s[1]).castVote(D("a")); await c.connect(s[1]).castVote(D("b")); assert.equal(Number(await c.ballotCount()), 1); assert.equal(await c.ballotDigest(s[1].address), D("b")); });
  it("S2 rejects an unregistered address", async () => { const { s, c, t } = await sealed(); await at(t + 101); await rej(c.connect(s[20]).castVote(D("a")), /not registered/); });
  it("S3 rejects votes outside the window", async () => { const { s, c, t } = await sealed(); await rej(c.connect(s[1]).castVote(D("a")), /not started/); await at(t + 1001); await rej(c.connect(s[1]).castVote(D("a")), /ended/); });
  it("S4 rejects late registration", async () => { const { s, c, t } = await sealed(); await at(t + 101); await rej(c.registerVoters([s[30].address]), /roll closed/); });
  it("S5 a replayed signed transaction is refused", async () => { const { s, c, t } = await sealed(); await at(t + 101); const w = ethers.Wallet.createRandom().connect(ethers.provider); const { c: c2, t: t2 } = await (async () => { const t2 = await now(); const c2 = await (await ethers.getContractFactory("SealedElection")).deploy(t2 + 100, t2 + 1000, 2, D("key")); await c2.registerVoters([w.address]); await s[0].sendTransaction({ to: w.address, value: 10n ** 18n }); return { c: c2, t: t2 }; })(); await at(t2 + 101);
    const raw = await w.signTransaction(await w.populateTransaction(await c2.castVote.populateTransaction(D("a")))); await (await ethers.provider.broadcastTransaction(raw)).wait(); await rej(ethers.provider.broadcastTransaction(raw), /nonce|known|already/i); });
  it("S6 exposes no tally before publication and refuses early publication", async () => { const { s, c, t } = await sealed(); await at(t + 101); await c.connect(s[1]).castVote(D("a")); await rej(c.tally(), /not published/); await rej(c.publishTally([1, 0], D("p")), /not ended/); });
  it("S7 only the registrar publishes, once, within the ballot count", async () => { const { s, c, t } = await sealed(); await at(t + 101); await c.connect(s[1]).castVote(D("a")); await at(t + 1001); await rej(c.connect(s[2]).publishTally([1, 0], D("p")), /only registrar/); await rej(c.publishTally([2, 0], D("p")), /more votes/); await c.publishTally([1, 0], D("p")); await rej(c.publishTally([0, 1], D("p")), /already published/); });
  it("S8 events carry no candidate field", () => { return ethers.getContractFactory("SealedElection").then((f) => { assert.deepEqual(f.interface.getEvent("BallotCast").inputs.map((i) => i.name), ["voter", "digest", "replaced"]); }); });
  it("S9 LIMIT: the registrar can still enrol a fake voter before opening", async () => { const { s, c, t } = await sealed(); await c.registerVoters([s[40].address]); await at(t + 101); await c.connect(s[40]).castVote(D("a")); assert.equal(Number(await c.ballotCount()), 1); });
});
describe("Encrypted ballot protocol", () => {
  const E = "1337:0xC0", m = 2, T = [1, 2, 3].map((i) => B.trustee(i, E)), pubs = T.map((t) => t.pub), K = B.jointKey(pubs, E);
  it("E1 end to end: encrypt, commit, fetch, verify, tally, publish", async () => {
    const { s, c, t } = await sealed(); await at(t + 101); const choice = [0, 1, 1, 0, 1, 1, 0, 1], store = new Map();
    for (let i = 0; i < 8; i++) { const b = B.bytes(B.encrypt(K, choice[i], m, E + ":" + s[i + 1].address)); const d = B.digest(b); store.set(B.cid(d), b); await c.connect(s[i + 1]).castVote(d); }
    const ok = []; for (let i = 0; i < 8; i++) { const d = await c.ballotDigest(s[i + 1].address), b = store.get(B.cid(d)); assert.equal(B.digest(b), d); const j = JSON.parse(b); assert.ok(B.verify(K, j, m, E + ":" + s[i + 1].address)); ok.push(j); }
    const agg = B.aggregate(ok, m), sh = T.map((x) => B.partial(x, agg, E)), r = B.openTally(agg, pubs, sh, E, 8); assert.deepEqual(r, [3, 5]);
    await at(t + 1001); await c.publishTally(r, B.digest(B.bytes(sh))); assert.deepEqual((await c.tally()).map(Number), [3, 5]);
  });
  it("E2 a ballot copied by another voter fails verification", () => { const b = B.encrypt(K, 0, m, E + ":alice"); assert.ok(B.verify(K, b, m, E + ":alice")); assert.ok(!B.verify(K, b, m, E + ":bob")); assert.ok(!B.verify(K, { ...b, ctx: E + ":bob" }, m, E + ":bob")); });
  it("E3 ballots for two candidates, none, or value 2 are rejected", () => { const { G, mul, rnd } = B._; for (const v of [[1, 1], [0, 0], [2, 0]]) { const rs = [rnd(), rnd()], ct = rs.map((r, j) => [mul(G, r), mul(K, r).add(mul(G, BigInt(v[j])))]); assert.ok(!B.verify(K, B.prove(K, ct, rs, v, "x"), m, "x")); } });
  it("E4 altering any one byte of a stored ballot changes the CID", () => { const b = B.bytes(B.encrypt(K, 1, m, "x")), c0 = B.cid(B.digest(b)); for (let i = 0; i < b.length; i++) { const q = Buffer.from(b); q[i] ^= 1; assert.notEqual(B.cid(B.digest(q)), c0); } });
  it("E5 a false decryption share is detected", () => { const bs = [0, 1, 1].map((v, i) => B.encrypt(K, v, m, "v" + i)), agg = B.aggregate(bs, m), sh = T.map((t) => B.partial(t, agg, E)); sh[1][0].D = sh[1][1].D; assert.throws(() => B.openTally(agg, pubs, sh, E, 3), /bad decryption share 2/); });
  it("E6 two of three trustees cannot open the tally", () => { const agg = B.aggregate([B.encrypt(K, 0, m, "a")], m), sh = T.slice(0, 2).map((t) => B.partial(t, agg, E)); assert.throws(() => B.openTally(agg, pubs.slice(0, 2), sh, E, 50), /no discrete log/); });
  it("E7 a rogue trustee key without proof of possession is refused", () => { const x = B.trustee(3, E); assert.throws(() => B.jointKey([pubs[0], pubs[1], { ...x.pub, X: pubs[0].X }], E), /bad trustee key/); });
  it("E8 LIMIT: a voter who reveals the randomness can prove the vote", () => { const { G, mul, rnd } = B._; const r = rnd(), A = mul(G, r), C = mul(K, r).add(G); assert.ok(A.equals(mul(G, r)) && C.subtract(mul(K, r)).equals(G)); });
});
