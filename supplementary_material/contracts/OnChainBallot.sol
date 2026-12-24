// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Baselines for the storage comparison. Same eligibility, window and
/// one-vote checks in every function; only the ballot storage differs.
contract OnChainBallot {
    address public owner;
    uint64 public votingStart;
    uint64 public votingEnd;
    mapping(address => bool) public registered;
    mapping(address => bool) public voted;
    mapping(address => bytes) public ballots;
    mapping(address => bytes32) public digests;
    uint256 public ballotCount;
    event BallotCast(address indexed voter);
    event BallotData(address indexed voter, bytes ballot);
    event BallotDigest(address indexed voter, bytes32 digest);

    constructor(uint64 s, uint64 e) { owner = msg.sender; votingStart = s; votingEnd = e; }

    function registerVoters(address[] calldata v) external {
        require(msg.sender == owner, "only owner");
        for (uint256 i = 0; i < v.length; i++) registered[v[i]] = true;
    }
    function _check() private {
        require(registered[msg.sender], "not registered");
        require(block.timestamp >= votingStart && block.timestamp <= votingEnd, "closed");
        require(!voted[msg.sender], "already voted");
        voted[msg.sender] = true;
        ballotCount += 1;
    }
    /// B1: full ballot in contract storage
    function castStored(bytes calldata ballot) external { _check(); ballots[msg.sender] = ballot; emit BallotCast(msg.sender); }
    /// B2: full ballot in an event log (cheapest fully on-chain option)
    function castLogged(bytes calldata ballot) external { _check(); emit BallotData(msg.sender, ballot); }
    /// B3: 32-byte digest only, ballot kept off-chain
    function castDigest(bytes32 digest) external { _check(); digests[msg.sender] = digest; emit BallotDigest(msg.sender, digest); }
}
