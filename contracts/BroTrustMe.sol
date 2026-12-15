// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Bro, Trust Me: two truths, one lie, may resibo
/// @notice The teller commits to a lie. Each other player locks one guess.
/// Revealing the lie scores the whole round and either ends the game or advances to the next teller.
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
        uint256 voteCount;   // how many votes were cast
    }

    /// @notice Number of rounds started so far. Round IDs are 1..roundCount.
    uint256 public roundCount;

    mapping(uint256 => Round) private rounds;

    // Zero means no vote. Transaction inputs are public even for private storage.
    mapping(uint256 => mapping(address => uint8)) private guesses;

    /// @notice Total score of each player across all rounds (one global game).
    mapping(address => uint256) public scores;

    /// @notice True for members of the selected roster.
    mapping(address => bool) public isPlayer;

    address[] private players;
    uint256 public constant MAX_PLAYERS = 5;
    enum Phase { Setup, Tell, Guess, RevealLie, Finished }

    function winningScore() public view returns (uint256) {
        return 3 * players.length;
    }

    /// Select the table once, in the order players will tell stories.
    function startGame(address[] calldata roster) external {
        require(players.length == 0, "Game already started");
        require(roster.length >= 2 && roster.length <= MAX_PLAYERS, "Choose 2 to 5 players");
        require(roster[0] == msg.sender, "First player must start");
        for (uint256 i = 0; i < roster.length; i++) {
            address player = roster[i];
            require(player != address(0) && !isPlayer[player], "Invalid or duplicate player");
            isPlayer[player] = true;
            players.push(player);
        }
    }

    /// Guesses go around the table starting just after the teller.
    function getTurn() public view returns (Phase phase, address player) {
        uint256 n = players.length;
        if (n == 0) return (Phase.Setup, address(0));
        Round storage round = rounds[roundCount];
        if (roundCount == 0 || round.lieRevealed) {
            // Check the final tally, including every point awarded in the last round.
            uint256 target = winningScore();
            for (uint256 i = 0; i < n; i++) {
                if (scores[players[i]] >= target) return (Phase.Finished, address(0));
            }
            return (Phase.Tell, players[roundCount % n]);
        }
        if (round.voteCount < n - 1)
            return (Phase.Guess, players[(roundCount + round.voteCount) % n]);
        return (Phase.RevealLie, round.teller);
    }

    function _checkTurn(Phase expected) private view {
        (Phase phase, address player) = getTurn();
        require(phase != Phase.Finished, "Game over");
        require(phase == expected && player == msg.sender, "Not your turn");
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    event RoundStarted(uint256 indexed roundId, address indexed teller);
    event StoriesPublished(uint256 indexed roundId, string[3] stories);
    event VoteCommitted(uint256 indexed roundId, address indexed voter);
    event LieRevealed(uint256 indexed roundId, uint8 lie, uint256 votesCast);
    event VoteScored(uint256 indexed roundId, address indexed voter, bool correct);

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
        return _startRound(lieHash);
    }

    /// @notice Publish the three public statements with the hidden answer in one transaction.
    /// The page reads this event for each round. The contract only needs the hash for scoring.
    function startRoundWithStories(bytes32 lieHash, string[3] calldata stories)
        external returns (uint256 roundId)
    {
        for (uint256 i = 0; i < stories.length; i++) {
            uint256 size = bytes(stories[i]).length;
            require(size > 0 && size <= 512, "Invalid story length");
        }
        roundId = _startRound(lieHash);
        emit StoriesPublished(roundId, stories);
    }

    // Spoken and written rounds use exactly the same scoring and commitment rules.
    function _startRound(bytes32 lieHash) private returns (uint256 roundId) {
        require(lieHash != bytes32(0), "Lie hash is empty");

        _checkTurn(Phase.Tell);
        roundCount++;
        roundId = roundCount;

        Round storage round = rounds[roundId];
        round.teller = msg.sender;
        round.lieHash = lieHash;

        emit RoundStarted(roundId, msg.sender);
    }

    // ------------------------------------------------------------------
    // Feature 2: Lock one guess per player
    // ------------------------------------------------------------------

    function commitVote(uint256 roundId, uint8 guess) external roundExists(roundId) {
        Round storage round = rounds[roundId];
        require(!round.lieRevealed, "Voting is closed");
        require(msg.sender != round.teller, "Teller cannot vote");
        require(guesses[roundId][msg.sender] == 0, "Already voted");
        require(guess >= MIN_CHOICE && guess <= MAX_CHOICE, "Guess must be 1, 2 or 3");
        _checkTurn(Phase.Guess);

        guesses[roundId][msg.sender] = guess;
        round.voteCount++;
        emit VoteCommitted(roundId, msg.sender);
    }

    /// @notice Each guess awards exactly one point, to the correct voter
    /// or to the teller if that voter was fooled.
    function revealLie(uint256 roundId, uint8 lie, bytes32 secret) external roundExists(roundId) {
        Round storage round = rounds[roundId];

        require(msg.sender == round.teller, "Only the teller can reveal");
        require(!round.lieRevealed, "Lie already revealed");
        require(lie >= MIN_CHOICE && lie <= MAX_CHOICE, "Lie must be 1, 2 or 3");
        require(computeHash(lie, secret, msg.sender) == round.lieHash, "Lie does not match hash");

        _checkTurn(Phase.RevealLie);
        round.lieRevealed = true;
        round.lie = lie;
        emit LieRevealed(roundId, lie, round.voteCount);

        for (uint256 i = 0; i < players.length; i++) {
            address voter = players[i];
            if (voter == round.teller) continue;
            bool correct = guesses[roundId][voter] == lie;
            scores[correct ? voter : round.teller]++;
            emit VoteScored(roundId, voter, correct);
        }
    }

    // ------------------------------------------------------------------
    // Reads (free to call)
    // ------------------------------------------------------------------

    /// @notice Verify the teller's original commitment.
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

}
