# Bro, Trust Me: Plan

*Two truths. One lie. May resibo.*

SE 4234 / SE 4244 Cryptography / Blockchain · Mini-dApp, Part 1 (Prelim)

## Group

| | |
|---|---|
| **Group** | SUMAN |
| **Leader** | Paul Andrei Ardiente |
| **Member** | Nicholae Sara |

## Problem

"Two truths and a lie" runs on trust. The storyteller can quietly change which story was the lie after seeing everyone's guesses, and players can change their guess after hearing the answer. Scores live on someone's notes and can be edited, and nobody checks whose turn it is. There is no receipt (*resibo*) for who said what, or when.

## Scope

**In scope:**
- A game for a fixed table of 2 to 5 players, taking turns in seating order.
- The teller locks the lie as a hash before anyone guesses, and can't change it later.
- Each other player locks one guess per round, in turn.
- Revealing the lie scores the whole round automatically. The game ends when someone reaches the target score (3 × number of players).
- The three stories can be told out loud or written on-chain.
- Web page with MetaMask, plus the Hardhat console for the demo.

**Out of scope:**
- Real money or real ETH: test accounts only.
- Hiding guesses cryptographically (see Known limitations).
- Deadlines for slow players, player names, and deploying to a public network.

## Users

Groups of friends (*barkada*) playing at parties, hangouts or in class, 2 to 5 at a table. Each player uses a wallet (in Part 1, the Hardhat test accounts).

## Why blockchain, not a normal database?

1. **Nobody can change the lie afterwards.** The teller locks the lie as a hash *before* anyone guesses. A database admin (or the host) could edit a row; a stored hash cannot be changed, and revealing a different answer fails the hash check.
2. **Guesses are final.** Once a guess is sent it can't be replaced ("Already voted"), and the lie is only revealed after everyone has guessed.
3. **Rules are enforced by code, not by the host.** Turn order, one guess per player, the teller can't guess, and scores change only by the rules. No one runs the server, so no one can bend it.
4. **Scoring is automatic and public.** One transaction scores the whole round. Anyone can read every round, score and winner, and every action is signed by a wallet. That's the *resibo*.

## Roles

| Role | Who | Can do |
|---|---|---|
| **First player** | Whoever calls `startGame` | Picks the table (2–5 wallets, in turn order). Must be first in the list. |
| **Teller** | The player whose turn it is to tell | Lock the lie (with or without written stories), then reveal it. Cannot guess in their own round. |
| **Guesser** | Every other player at the table | Lock one guess per round, when it's their turn. |
| **Anyone** | Any wallet, free | Read the turn, rounds, scores, players and winners. |

There is no owner or admin. Tellers rotate: in round *n*, player *(n − 1) mod table size* tells (counting from 0), and guesses go around the table starting just after the teller.

## On-chain data

| Data | Type | Meaning |
|---|---|---|
| `players`, `isPlayer` | `address[]`, `mapping(address => bool)` | The table, in turn order, set once by `startGame` |
| `roundCount` | `uint256` | Rounds started so far. Round IDs are 1 to `roundCount`. |
| `rounds[roundId]` | `Round` | `teller`, `lieHash`, `lieRevealed`, `lie` (0 until revealed), `voteCount` |
| `guesses[roundId][player]` | `uint8` (private) | The player's guess, 1–3 (0 = no guess yet) |
| `scores[player]` | `uint256` | Total score in this game |
| `MAX_PLAYERS`, `winningScore()` | constant, view | 5 players max; target = 3 × number of players |

**Hash used for the lie:**
`keccak256(abi.encodePacked(uint8 lie, bytes32 secret, address teller))`
The random 32-byte `secret` stops anyone guessing the hash by trying 1, 2 and 3. The teller's address ties the commitment to the teller.

**Stories:** told out loud (not stored), or written with `startRoundWithStories`, which publishes them in the `StoriesPublished` event. Written stories are public and permanent; the lie stays hidden until revealed.

## Scoring

- Scoring happens all at once, when the teller reveals the lie.
- Each guess gives exactly **1 point**: to the **guesser** if they found the lie, or to the **teller** if the guesser was fooled.
- So the teller gets **+1 per friend fooled**, and each correct guesser gets **+1**.
- The game ends as soon as someone has **3 × the number of players** (for example 12 with 4 players). Ties share the win.

## Features and functions

### Feature 0: Set up the table

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `startGame(address[] roster)` | The first wallet in `roster`, once | Stores the 2–5 players in turn order. | nothing |

Rejects: "Game already started", "Choose 2 to 5 players", "First player must start", "Invalid or duplicate player".

### Feature 1: Lock the lie

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `startRound(bytes32 lieHash)` | The player whose turn it is to tell | New round with the caller as teller and the lie hash stored. Emits `RoundStarted`. | `roundId` |
| `startRoundWithStories(bytes32 lieHash, string[3] stories)` | Same | Same, and publishes the three written stories (1–512 bytes each) in `StoriesPublished`. | `roundId` |

Rejects: "Lie hash is empty", "Not your turn", "Game over", and "Invalid story length" for written stories.

### Feature 2: Lock a guess

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `commitVote(uint256 roundId, uint8 guess)` | The guesser whose turn it is, once per round, before the lie is revealed | Stores the guess, `voteCount + 1`. Emits `VoteCommitted` (without the number). | nothing |

Rejects: "Round does not exist", "Voting is closed", "Teller cannot vote", "Already voted", "Guess must be 1, 2 or 3", "Not your turn".

### Feature 3: Reveal and score

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `revealLie(uint256 roundId, uint8 lie, bytes32 secret)` | That round's teller, once, after everyone has guessed | Checks the hash, stores the lie, **closes voting**, and gives 1 point per guess (guesser if right, teller if fooled). Emits `LieRevealed` and one `VoteScored` per guesser. | nothing |

Rejects: "Round does not exist", "Only the teller can reveal", "Lie already revealed", "Lie must be 1, 2 or 3", "Lie does not match hash", "Not your turn" (someone hasn't guessed yet).

### Read functions (free, no transaction)

| Function | Returns |
|---|---|
| `getTurn()` | the current phase (0 Setup, 1 Tell, 2 Guess, 3 RevealLie, 4 Finished) and whose turn it is |
| `getRound(roundId)` | `teller`, `lieRevealed`, `lie`, `voteCount` |
| `scores(player)` | the player's total score |
| `getPlayers()` | the table, in turn order |
| `winningScore()` | the target score (3 × players) |
| `getWinners()` | all players tied at the top score, and that score (empty list and 0 if nobody has scored) |
| `computeHash(choice, secret, player)` | the commit hash (helper) |
| `roundCount()`, `isPlayer(addr)` | number of rounds; whether an address is at the table |

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Web page (frontend/)"]
        UI["Bro, Trust Me UI<br/>makes the lie secret + hash<br/>with ethers.js"]
    end
    MM["MetaMask<br/>signs each transaction<br/>with the player's wallet"]
    subgraph Chain["Hardhat local node (chain 31337)"]
        C["BroTrustMe contract"]
    end

    UI -- "startGame(roster)<br/>startRound / startRoundWithStories<br/>commitVote(roundId, guess)<br/>revealLie(roundId, lie, secret)" --> MM
    MM -- "signed transactions" --> C
    UI -. "free reads: getTurn, getRound, scores,<br/>getPlayers, getWinners, winningScore" .-> C
    C -. "events: RoundStarted, StoriesPublished,<br/>VoteCommitted, LieRevealed, VoteScored" .-> UI
```

The web page is in `frontend/` (`npm run ui`, see [PLAY.md](PLAY.md)). Reads go to the node through the page's small server, and writes are signed by MetaMask. For playing on one laptop, the page can also send as one of the node's test accounts.

The Part 1 defense also calls every function from the Hardhat console ([DEMO.md](DEMO.md)). There, `ethers.getSigners()` gives the test accounts that sign each transaction.

## Known limitations

- **Guesses are not secret on-chain.** The contract keeps them in a `private` mapping and the events don't include the number, but every transaction's inputs are public. Someone reading the chain could see earlier guesses before their own turn. Only the lie is protected by commit-reveal.
- **A player who never takes their turn** stalls the game. There is no deadline or skip.
- **One game per deployment.** The table is fixed by `startGame`; a new game needs a fresh deployment.
- **Written stories are public and permanent.** Keep personal details out.
- **Ties** return every tied player, not one winner.
