// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Sealed-ballot election. The chain never sees the candidate choice and no
/// running tally exists. Each voter commits the SHA-256 digest of an encrypted
/// ballot; the digest is the multihash of the ballot's CIDv1 (raw codec), so
/// the CID can be rebuilt from the ledger alone. One election per deployment.
contract SealedElection {
    address public immutable registrar;
    uint64 public immutable votingStart;
    uint64 public immutable votingEnd;
    uint256 public immutable candidateCount;
    bytes32 public immutable keyDigest; // SHA-256 of the election public-key file

    mapping(address => bool) public registered;
    mapping(address => bytes32) public ballotDigest;
    uint256 public registeredCount;
    uint256 public ballotCount; // voters who have a ballot, not ballots sent

    bool public tallyPublished;
    uint256[] private result;
    bytes32 public proofDigest;

    event VoterRegistered(address indexed voter);
    event BallotCast(address indexed voter, bytes32 digest, bool replaced);
    event TallyPublished(uint256[] counts, bytes32 proofDigest);

    modifier onlyRegistrar() { require(msg.sender == registrar, "only registrar"); _; }

    constructor(uint64 start, uint64 end, uint256 candidates_, bytes32 keyDigest_) {
        require(start > block.timestamp && end > start, "invalid period");
        require(candidates_ > 1 && keyDigest_ != bytes32(0), "invalid setup");
        registrar = msg.sender;
        votingStart = start;
        votingEnd = end;
        candidateCount = candidates_;
        keyDigest = keyDigest_;
    }

    /// The roll closes when voting opens.
    function registerVoters(address[] calldata voters) external onlyRegistrar {
        require(block.timestamp < votingStart, "roll closed");
        for (uint256 i = 0; i < voters.length; i++) {
            address v = voters[i];
            require(v != address(0) && v != registrar, "invalid address");
            require(!registered[v], "already registered");
            registered[v] = true;
            emit VoterRegistered(v);
        }
        registeredCount += voters.length;
    }

    /// A voter may replace the ballot until voting closes; only the last counts.
    function castVote(bytes32 digest) external {
        require(registered[msg.sender], "not registered");
        require(block.timestamp >= votingStart, "voting not started");
        require(block.timestamp <= votingEnd, "voting ended");
        require(digest != bytes32(0), "invalid digest");
        bool replaced = ballotDigest[msg.sender] != bytes32(0);
        if (!replaced) ballotCount += 1;
        ballotDigest[msg.sender] = digest;
        emit BallotCast(msg.sender, digest, replaced);
    }

    /// Counts are accepted once, after closing. Their correctness is checked
    /// off-chain by anyone, using the decryption proofs behind proofDigest.
    function publishTally(uint256[] calldata counts, bytes32 proofDigest_) external onlyRegistrar {
        require(block.timestamp > votingEnd, "voting not ended");
        require(!tallyPublished, "already published");
        require(counts.length == candidateCount && proofDigest_ != bytes32(0), "invalid tally");
        uint256 sum;
        for (uint256 i = 0; i < counts.length; i++) sum += counts[i];
        require(sum <= ballotCount, "more votes than ballots");
        tallyPublished = true;
        result = counts;
        proofDigest = proofDigest_;
        emit TallyPublished(counts, proofDigest_);
    }

    function tally() external view returns (uint256[] memory) {
        require(tallyPublished, "tally not published");
        return result;
    }
}
