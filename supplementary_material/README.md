# Supplementary material: sealed-ballot evaluation

Code and raw results for the chapter "A Decentralized and Cost-Efficient e-Voting Framework using a Hybrid Blockchain-IPFS Architecture".
Research code: not audited, not constant-time, not for real elections.

- `contracts/Election.sol` - the original prototype contract, unchanged (repository commit a6971ed)
- `contracts/SealedElection.sol` - the redesign; `contracts/OnChainBallot.sol` - storage baselines B1 to B3
- `lib/ballot.js` - encryption, proofs, verification, tally, CID calculation
- `test/security.test.js` - 25 tests; names marked LEAK, ABUSE, GAP or LIMIT demonstrate a known weakness
- `results/` - raw results used in Tables 4 to 7 and Figure 4 (gas figures repeat almost exactly; times depend on the machine)

Run (Node.js 24):

    npm install
    npm test
    npm run gas
    npm run capacity
    npm run crypto

`scripts/ipfs.js` needs a local Kubo node with its API on port 5001. `scripts/l2fee.js` reads public fee data from Base.
