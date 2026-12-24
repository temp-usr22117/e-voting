// how many first-time votes fit in one 60M-gas block -> results/capacity.json
const { ethers, network } = require("hardhat"); const fs = require("fs"); const { randomBytes } = require("crypto");
(async () => { const s = await ethers.getSigners(), v = s.slice(1), o = {}, send = (m, p) => network.provider.send(m, p), now = async () => (await ethers.provider.getBlock("latest")).timestamp;
  for (const name of (process.env.ONLY || "Election,SealedElection").split(",")) { const t = await now(), P = name === "Election"; let c;
    if (P) { c = await (await ethers.getContractFactory(name)).deploy(); await c.addCandidate("A"); await c.addCandidate("B"); for (const x of v) await c.registerVoter(x.address); }
    else { c = await (await ethers.getContractFactory(name)).deploy(t + 100000, t + 900000, 2, randomBytes(32)); for (let i = 0; i < v.length; i += 100) await c.registerVoters(v.slice(i, i + 100).map((x) => x.address)); }
    const S = P ? (await now()) + 10 : t + 100000; if (P) await c.setVotingPeriod(S, S + 900000); await send("evm_setNextBlockTimestamp", [S + 1]); await send("evm_mine", []);
    await send("evm_setAutomine", [false]); const gl = P ? 160000 : 110000;
    for (const x of v) await (P ? c.connect(x).castVote(1, randomBytes(32), { gasLimit: gl }) : c.connect(x).castVote(randomBytes(32), { gasLimit: gl }));
    await send("evm_mine", []); const b = await ethers.provider.getBlock("latest"); o[name] = { pending: v.length, included: b.transactions.length, gasUsed: Number(b.gasUsed), gasLimit: Number(b.gasLimit) }; while ((await send("eth_getBlockByNumber", ["pending", false])).transactions.length) await send("evm_mine", []); await send("evm_setAutomine", [true]); }
  fs.writeFileSync(`results/capacity${process.env.ONLY ? "-" + process.env.ONLY : ""}.json`, JSON.stringify(o, null, 1)); console.log(o); })();
