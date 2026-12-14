// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Bro, Trust Me: two truths, one lie, may resibo
/// @notice A teller tells three stories, one of them a lie. Everyone else
///         guesses which one is the lie. Both the lie and the guesses use
///         commit-reveal: a hash goes on-chain first, and the real number is
///         revealed later and checked against that hash.
/// @dev    Flow of one round:
///           1. teller   -> startRound(lieHash)            (Lock the lie)
///           2. players  -> commitVote(roundId, voteHash)  (Cast a vote)
///           3. teller   -> revealLie(roundId, lie, secret)  (closes voting)
///           4. players  -> revealVote(roundId, guess, secret)
///         Hash = keccak256(abi.encodePacked(uint8 choice, bytes32 secret, address player))
contract BroTrustMe {
    // ------------------------------------------------------------------
    // Data
    // ------------------------------------------------------------------

    uint8 public constant MIN_CHOICE = 1;
    uint8 public constant MAX_CHOICE = 3;

    struct Round {
        address teller;      // who started the round and knows the lie
        bytes32 lieHash;     // hash of (lie, secret, teller)
        bool lieRevealed;    // true once the teller revealed: voting is closed
        uint8 lie;           // 0 until revealed, then 1, 2 or 3
        uint256 voteCount;   // how many hidden votes were cast
    }

    struct Vote {
        bytes32 voteHash;    // hash of (guess, secret, voter); 0 = has not voted
        bool revealed;       // true once the voter revealed their guess
        uint8 guess;         // 0 until revealed, then 1, 2 or 3
    }

    /// @notice Number of rounds started so far. Round IDs are 1..roundCount.
    uint256 public roundCount;

    mapping(uint256 => Round) private rounds;

    /// @notice votes[roundId][player] -> that player's vote in that round.
    mapping(uint256 => mapping(address => Vote)) public votes;

    /// @notice Total score of each player across all rounds (one global game).
    mapping(address => uint256) public scores;

    /// @notice True once an address has started a round or voted.
    mapping(address => bool) public isPlayer;

    address[] private players;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event RoundStarted(uint256 indexed roundId, address indexed teller);
    event VoteCommitted(uint256 indexed roundId, address indexed voter);
    event LieRevealed(uint256 indexed roundId, uint8 lie, uint256 votesCast);
    event VoteRevealed(uint256 indexed roundId, address indexed voter, uint8 guess, bool correct);

    // ------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------

    modifier roundExists(uint256 roundId) {
        require(roundId >= 1 && roundId <= roundCount, "Round does not exist");
        _;
    }

    // ------------------------------------------------------------------
    // Feature 1: Lock the lie
    // ------------------------------------------------------------------

    /// @notice Start a new round. The caller becomes its teller.
    /// @param lieHash computeHash(lie, secret, tellerAddress), made off-chain
    /// @return roundId the ID of the new round
    function startRound(bytes32 lieHash) external returns (uint256 roundId) {
        require(lieHash != bytes32(0), "Lie hash is empty");

        roundCount++;
        roundId = roundCount;

        Round storage round = rounds[roundId];
        round.teller = msg.sender;
        round.lieHash = lieHash;

        _addPlayer(msg.sender);
        emit RoundStarted(roundId, msg.sender);
    }

    // ------------------------------------------------------------------
    // Feature 2: Cast a vote (hidden until revealed)
    // ------------------------------------------------------------------

    /// @notice Cast a hidden vote: one per wallet per round, teller excluded.
    /// @param voteHash computeHash(guess, secret, voterAddress), made off-chain
    function commitVote(uint256 roundId, bytes32 voteHash) external roundExists(roundId) {
        Round storage round = rounds[roundId];
        Vote storage vote = votes[roundId][msg.sender];

        require(!round.lieRevealed, "Voting is closed");
        require(msg.sender != round.teller, "Teller cannot vote");
        require(vote.voteHash == bytes32(0), "Already voted");
        require(voteHash != bytes32(0), "Vote hash is empty");

        vote.voteHash = voteHash;
        round.voteCount++;

        _addPlayer(msg.sender);
        emit VoteCommitted(roundId, msg.sender);
    }

    // ------------------------------------------------------------------
    // Feature 3: Reveal and score
    // ------------------------------------------------------------------

    /// @notice Teller reveals the lie. This closes voting and gives the
    ///         teller +1 per vote cast; each correct guess revealed later
    ///         takes 1 point back. Net teller score = players fooled.
    function revealLie(uint256 roundId, uint8 lie, bytes32 secret) external roundExists(roundId) {
        Round storage round = rounds[roundId];

        require(msg.sender == round.teller, "Only the teller can reveal");
        require(!round.lieRevealed, "Lie already revealed");
        require(lie >= MIN_CHOICE && lie <= MAX_CHOICE, "Lie must be 1, 2 or 3");
        require(computeHash(lie, secret, msg.sender) == round.lieHash, "Lie does not match hash");

        round.lieRevealed = true;
        round.lie = lie;
        scores[round.teller] += round.voteCount;

        emit LieRevealed(roundId, lie, round.voteCount);
    }

    /// @notice Voter reveals their guess after the lie is out.
    ///         Correct guess: voter +1, teller -1. Wrong guess: no change.
    /// @return correct true if the guess matched the lie
    function revealVote(uint256 roundId, uint8 guess, bytes32 secret)
        external
        roundExists(roundId)
        returns (bool correct)
    {
        Round storage round = rounds[roundId];
        Vote storage vote = votes[roundId][msg.sender];

        require(round.lieRevealed, "Lie not revealed yet");
        require(vote.voteHash != bytes32(0), "You did not vote");
        require(!vote.revealed, "Vote already revealed");
        require(guess >= MIN_CHOICE && guess <= MAX_CHOICE, "Guess must be 1, 2 or 3");
        require(computeHash(guess, secret, msg.sender) == vote.voteHash, "Guess does not match hash");

        vote.revealed = true;
        vote.guess = guess;

        correct = (guess == round.lie);
        if (correct) {
            scores[msg.sender] += 1;
            // Safe: the teller received +1 for this vote in revealLie,
            // and each vote can only be revealed once.
            scores[round.teller] -= 1;
        }

        emit VoteRevealed(roundId, msg.sender, guess, correct);
    }

    // ------------------------------------------------------------------
    // Reads (free to call)
    // ------------------------------------------------------------------

    /// @notice The hash both commits use. Players compute it off-chain
    ///         before committing; the contract recomputes it when revealing.
    function computeHash(uint8 choice, bytes32 secret, address player) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(choice, secret, player));
    }

    function getRound(uint256 roundId)
        external
        view
        roundExists(roundId)
        returns (address teller, bool lieRevealed, uint8 lie, uint256 voteCount)
    {
        Round storage round = rounds[roundId];
        return (round.teller, round.lieRevealed, round.lie, round.voteCount);
    }

    function getPlayers() external view returns (address[] memory) {
        return players;
    }

    /// @notice Every player tied at the highest score, plus that score.
    ///         Returns an empty list and 0 if nobody has scored yet.
    function getWinners() external view returns (address[] memory winners, uint256 topScore) {
        uint256 winnerCount = 0;

        // Pass 1: find the top score and how many players have it.
        for (uint256 i = 0; i < players.length; i++) {
            uint256 score = scores[players[i]];
            if (score > topScore) {
                topScore = score;
                winnerCount = 1;
            } else if (score == topScore) {
                winnerCount++;
            }
        }

        if (topScore == 0) {
            return (new address[](0), 0);
        }

        // Pass 2: collect the players with the top score.
        winners = new address[](winnerCount);
        uint256 next = 0;
        for (uint256 i = 0; i < players.length; i++) {
            if (scores[players[i]] == topScore) {
                winners[next] = players[i];
                next++;
            }
        }
    }

    // ------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------

    function _addPlayer(address player) private {
        if (!isPlayer[player]) {
            isPlayer[player] = true;
            players.push(player);
        }
    }
}
