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

"Two truths and a lie" runs on trust. The storyteller can quietly change which story was the lie after seeing everyone's guesses, and players can change their guess after hearing the answer. Scores live on someone's notes and can be edited. There is no receipt (*resibo*) for who said what, or when.

## Users

Groups of friends (*barkada*) playing at parties, hangouts or in class. Each player uses a wallet (in Part 1, the Hardhat test accounts).

## Why blockchain, not a normal database?

1. **Nobody can change the answer afterwards.** The teller locks the lie as a hash *before* anyone votes. A database admin (or the host) could edit a row; a stored hash cannot be changed, and revealing a different answer fails the hash check.
2. **Votes are locked too.** Guesses are also committed as hashes, so nobody can switch to the right answer after the lie is revealed.
3. **Rules are enforced by code, not by the host.** One vote per wallet, the teller can't vote, scores only change by the rules. No one runs the server, so no one can bend it.
4. **Scores are a public receipt.** Anyone can read every round, vote and score. That's the *resibo*.

## Roles

| Role | Who | Can do |
|---|---|---|
| **Teller** | Whoever calls `startRound` (per round) | Lock the lie, reveal the lie. Cannot vote in their own round. |
| **Player** | Any other wallet | Cast one hidden vote per round, reveal it after the lie is revealed. |
| **Anyone** | Any wallet, free | Read rounds, votes, scores, players and winners. |

There is no owner or admin. Anyone can be a teller in one round and a player in another.

## On-chain data

| Data | Type | Meaning |
|---|---|---|
| `roundCount` | `uint256` | Rounds started so far. Round IDs are 1 to `roundCount`. |
| `rounds[roundId]` | `Round` | `teller`, `lieHash`, `lieRevealed`, `lie` (0 until revealed), `voteCount` |
| `votes[roundId][player]` | `Vote` | `voteHash` (0 = didn't vote), `revealed`, `guess` (0 until revealed) |
| `scores[player]` | `uint256` | Total score across all rounds (one global game) |
| `isPlayer[player]`, `players` | `bool`, `address[]` | Every wallet that has started a round or voted |

**Not on-chain:** the three stories. They are told out loud, so the contract only ever sees the numbers 1, 2 or 3.

**Hash used for both commits:**
`keccak256(abi.encodePacked(uint8 choice, bytes32 secret, address player))`
The random 32-byte `secret` stops anyone guessing the hash by trying 1, 2 and 3. The `player` address stops anyone copying someone else's hidden vote.

## Scoring

- When the teller reveals the lie, the teller gets **+1 for every vote cast**.
- Each player who reveals a **correct** guess gets **+1**, and the teller loses that 1 point back.
- So the teller ends with **+1 per player fooled**, and each correct guesser gets +1.
- A wrong guess can be revealed but changes nothing.
- **Winners:** every player tied at the highest score.

## Features and functions

### Feature 1: Lock the lie

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `startRound(bytes32 lieHash)` | Anyone (becomes the teller) | New round with the caller as teller and the lie hash stored. Adds caller to `players`. Emits `RoundStarted`. | `roundId` |

Rejects: empty hash.

### Feature 2: Cast a vote

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `commitVote(uint256 roundId, bytes32 voteHash)` | Any wallet except that round's teller, once per round, before the lie is revealed | Stores the hidden vote, `voteCount + 1`. Adds caller to `players`. Emits `VoteCommitted`. | nothing |

Rejects: round doesn't exist, voting closed, teller voting, already voted, empty hash.

### Feature 3: Reveal and score

| Function | Who may call | What it changes | Returns |
|---|---|---|---|
| `revealLie(uint256 roundId, uint8 lie, bytes32 secret)` | That round's teller, once | Checks the hash, stores the lie, **closes voting**, teller score `+ voteCount`. Emits `LieRevealed`. | nothing |
| `revealVote(uint256 roundId, uint8 guess, bytes32 secret)` | A player who voted in that round, once, after the lie is revealed | Checks the hash, stores the guess. If correct: player +1, teller −1. Emits `VoteRevealed`. | `correct` (bool) |

`revealLie` rejects: round doesn't exist, not the teller, already revealed, lie not 1–3, hash mismatch.
`revealVote` rejects: round doesn't exist, lie not revealed yet, didn't vote, already revealed, guess not 1–3, hash mismatch.

### Read functions (free, no transaction)

| Function | Returns |
|---|---|
| `getRound(roundId)` | `teller`, `lieRevealed`, `lie`, `voteCount` |
| `votes(roundId, player)` | `voteHash`, `revealed`, `guess` |
| `scores(player)` | the player's total score |
| `getPlayers()` | every player's address |
| `getWinners()` | all players tied at the top score, and that score (empty list and 0 if nobody has scored) |
| `computeHash(choice, secret, player)` | the commit hash (helper) |
| `roundCount()` | number of rounds |

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Web page (frontend/)"]
        UI["Bro, Trust Me UI<br/>makes secret + hash<br/>with ethers.js"]
    end
    MM["MetaMask<br/>signs each transaction<br/>with the player's wallet"]
    subgraph Chain["Hardhat local node (chain 31337)"]
        C["BroTrustMe contract"]
    end

    UI -- "startRound(lieHash)<br/>commitVote(roundId, voteHash)<br/>revealLie(roundId, lie, secret)<br/>revealVote(roundId, guess, secret)" --> MM
    MM -- "signed transactions" --> C
    UI -. "free reads: getRound, votes, scores,<br/>getPlayers, getWinners" .-> C
    C -. "events: RoundStarted, VoteCommitted,<br/>LieRevealed, VoteRevealed" .-> UI
```

The web page is in `frontend/` (`npm run ui`, see [PLAY.md](PLAY.md)). Reads go to the node through the page's small server, and writes are signed by MetaMask. For playing on one laptop, the page can also send as one of the node's test accounts.

The Part 1 defense also calls every function from the Hardhat console ([DEMO.md](DEMO.md)). There, `ethers.getSigners()` gives the test accounts that sign each transaction.

## Known limitations

- **Votes are hidden but voters are not.** Everyone can see *who* voted, just not what.
- **A teller who never reveals** leaves that round unscored. There is no deadline. Other rounds are unaffected because rounds are independent.
- **Fooled players don't need to reveal**, because the teller already got their point when revealing the lie.
- **Ties** return every tied player, not one winner.
- `getWinners()` loops over all players. That's fine for a party-sized game and free to call, but it would get slow with thousands of players.
