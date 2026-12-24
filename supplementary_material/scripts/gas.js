// deterministic gas measurements -> results/gas.json
const { ethers, network } = require("hardhat"); const fs = require("fs"); const B = require("../lib/ballot"); const { randomBytes } = require("crypto");
const g = async (p) => Number((await (await p).wait()).gasUsed);
const at = async (t) => { await network.provider.send("evm_setNextBlockTimestamp", [t]); await network.provider.send("evm_mine"); };
const now = async () => (await ethers.provider.getBlock("latest")).timestamp; const F = (n) => ethers.getContractFactory(n);
const st = (a) => ({ n: a.length, min: Math.min(...a), max: Math.max(...a), mean: Math.round(a.reduce((x, y) => x + y) / a.length) });
(async () => {
  const N = Number(process.env.ACCOUNTS) - 1, s = await ethers.getSigners(), v = s.slice(1, N + 1), o = { voters: N, solc: require("solc").version(), hardfork: "prague" };
  { // prototype
    const c = await (await F("Election")).deploy(); o.proto = { deploy: Number((await c.deploymentTransaction().wait()).gasUsed), addCandidate: await g(c.addCandidate("Candidate A")) }; await c.addCandidate("Candidate B");
    const r = []; for (const x of v) r.push(await g(c.registerVoter(x.address))); o.proto.register = st(r); const t = await now(); o.proto.setPeriod = await g(c.setVotingPeriod(t + 100, t + 90000)); await at(t + 101);
    const a = []; for (let i = 0; i < N; i++) a.push(await g(c.connect(v[i]).castVote(1 + (i % 2), randomBytes(32)))); o.proto.castVote = st(a); o.proto.castVoteFirst = a.slice(0, 4); o.proto.at = Object.fromEntries([8, 50, 100, 200, 500].filter((k) => k <= N).map((k) => [k, a[k - 1]]));
    await at(t + 90001); o.proto.finalize = await g(c.finalizeElection()); o.proto.reset = await g(c.resetElection());
  }
  { // sealed
    const t = await now(), c = await (await F("SealedElection")).deploy(t + 100000, t + 200000, 2, randomBytes(32)); o.sealed = { deploy: Number((await c.deploymentTransaction().wait()).gasUsed) }; let tot = 0;
    for (let i = 0; i < N; i += 100) tot += await g(c.registerVoters(v.slice(i, i + 100).map((x) => x.address))); o.sealed.registerPerVoter = Math.round(tot / N); await at(t + 100001);
    const a = [], b = []; for (const x of v) a.push(await g(c.connect(x).castVote(randomBytes(32)))); for (const x of v.slice(0, 50)) b.push(await g(c.connect(x).castVote(randomBytes(32)))); o.sealed.castVote = st(a); o.sealed.recast = st(b); o.sealed.at = Object.fromEntries([8, 50, 100, 200, 500].filter((k) => k <= N).map((k) => [k, a[k - 1]]));
    await at(t + 200001); o.sealed.publishTally = await g(c.publishTally([1, 1], randomBytes(32)));
  }
  { // storage baselines by ballot size
    const T = [1, 2, 3].map((i) => B.trustee(i, "e")), K = B.jointKey(T.map((t) => t.pub), "e"), ctx = "1337:" + v[0].address + ":" + v[1].address;
    const plain = Buffer.from(JSON.stringify({ voter: v[0].address, candidateId: 1, ts: Date.now(), electionId: "default", timestamp: Date.now(), version: "1.0" }));
    const real = { plain, enc2: B.bytes(B.encrypt(K, 0, 2, ctx)), enc5: B.bytes(B.encrypt(K, 0, 5, ctx)), enc10: B.bytes(B.encrypt(K, 0, 10, ctx)) }; o.ballotBytes = Object.fromEntries(Object.entries(real).map(([k, b]) => [k, b.length]));
    const cases = { ...real }; for (const z of [128, 256, 512, 1024, 2048, 4096]) cases["r" + z] = randomBytes(z);
    o.storage = {}; for (const [k, b] of Object.entries(cases)) { const t = await now(), c = await (await F("OnChainBallot")).deploy(t + 10, t + 90000); await c.registerVoters(v.slice(0, 6).map((x) => x.address)); await at(t + 11); await c.connect(v[5]).castDigest(randomBytes(32));
      o.storage[k] = { bytes: b.length, stored: await g(c.connect(v[0]).castStored(b, { gasLimit: 30000000 })), logged: await g(c.connect(v[1]).castLogged(b, { gasLimit: 30000000 })), digest: await g(c.connect(v[2]).castDigest(B.digest(b))) }; }
  }
  { o.resetByCandidates = {}; for (const k of [2, 10, 50, 100]) { const c = await (await F("Election")).deploy(); for (let i = 0; i < k; i++) await c.addCandidate("C" + i); await c.registerVoter(v[0].address); const t = await now(); await c.setVotingPeriod(t + 5, t + 50); await at(t + 51); await c.finalizeElection(); o.resetByCandidates[k] = await g(c.resetElection()); } }
  fs.writeFileSync("results/gas.json", JSON.stringify(o, null, 1)); console.log(JSON.stringify(o));
})();
