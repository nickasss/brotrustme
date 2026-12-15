# Defense study guide

Every member is graded individually, and code you can't explain earns no points. **Both of you must know everything in this guide.** The split below only says who presents which part first.

| Presents first | Paul (leader) | Nicholae |
|---|---|---|
| Slides | Problem, users, why blockchain, architecture | Features, function list, scoring |
| Code | Data, `startGame`, `getTurn` / `_checkTurn`, `startRound` / `startRoundWithStories`, `revealLie` | `roundExists`, `commitVote`, `computeHash`, `getWinners`, events |
| Demo | Start node, deploy, Setup, Feature 0, Feature 1 | Feature 2, rejections, Feature 3 |

---

## 1. The big idea: commit-reveal for the lie

Putting the answer on a blockchain means everyone can read it, so you can't store the lie directly. Instead:

1. **Commit:** store a *hash* of the lie. A hash is a fingerprint. You can't work backwards from it, but the same input always gives the same hash.
2. **Reveal:** later, send the real lie and the secret. The contract hashes them again and checks that it gets the same fingerprint.

Because the hash was stored first, **the teller can't change the lie later**: a different lie gives a different hash, and the `require` fails.

**Why the secret?** There are only 3 possible answers. Without a secret, anyone could hash 1, 2 and 3 themselves and see which one matches. A random 32-byte secret makes that impossible.

**Why the teller's address in the hash?** It ties the commitment to the teller who made it. Another wallet can't reuse a copied hash for its own round, because its reveal would be hashed with a different address.

**What about the guesses?** Guesses are sent as plain numbers (`commitVote(roundId, guess)`). They can't be changed once sent, and the lie is only revealed after everyone has guessed, so nobody can switch to the right answer. But they are **not secret**: see "Can a player cheat?" in section 3.

---

## 2. Walking through the contract

### Header

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
```
- **SPDX line:** the license.
- **`pragma`:** compile with Solidity 0.8.24 or newer within 0.8.x. We compile with 0.8.28.
- **Overflow safety:** since 0.8, arithmetic is checked automatically. If a number would overflow or underflow, the transaction reverts.

### Constants, struct and data

```solidity
uint8 public constant MIN_CHOICE = 1;
uint8 public constant MAX_CHOICE = 3;
uint256 public constant MAX_PLAYERS = 5;
struct Round { address teller; bytes32 lieHash; bool lieRevealed; uint8 lie; uint256 voteCount; }
enum Phase { Setup, Tell, Guess, RevealLie, Finished }
```
- **`constant`:** fixed at compile time, costs no storage.
- **`struct Round`:** one row per round. `lie` stays `0` until revealed; 0 is never a valid answer, so 0 means "hidden".
- **`enum Phase`:** names for the game's stages. In the console they show as numbers: 0 Setup, 1 Tell, 2 Guess, 3 RevealLie, 4 Finished.

| Variable | Meaning |
|---|---|
| `address[] private players` + `mapping(address => bool) public isPlayer` | The table in turn order. The array gives the order and lets us loop; the mapping makes "is X at the table?" instant and stops duplicates. |
| `uint256 public roundCount` | Rounds so far. Also the newest round's ID. |
| `mapping(uint256 => Round) private rounds` | Round ID → round data. Read through `getRound`. |
| `mapping(uint256 => mapping(address => uint8)) private guesses` | Round ID → player → guess (0 = no guess yet). |
| `mapping(address => uint256) public scores` | Player → total score. `public` creates a free getter `scores(player)`. |

**`private` doesn't mean secret.** It only stops *other contracts* from reading the variable. Anyone can read the raw storage or the transaction inputs. That's why the lie is stored as a hash.

### `startGame` (Feature 0)

```solidity
require(players.length == 0, "Game already started");
require(roster.length >= 2 && roster.length <= MAX_PLAYERS, "Choose 2 to 5 players");
require(roster[0] == msg.sender, "First player must start");
for (...) {
    require(player != address(0) && !isPlayer[player], "Invalid or duplicate player");
    isPlayer[player] = true;
    players.push(player);
}
```
- **Once only:** after the table is set, `players.length` is no longer 0.
- **First player must start:** whoever sets up the table must be in it, first.
- **No duplicates:** `isPlayer` is checked before adding, so one wallet can't take two seats.

### `getTurn` and `_checkTurn`

`getTurn()` works out the phase and whose turn it is from data already stored, so nothing extra is saved:

1. No players yet → **Setup**.
2. No round yet, or the last round's lie is revealed → if anyone has reached `winningScore()` (3 × players), **Finished**; otherwise **Tell**, by `players[roundCount % n]`. Tellers rotate round by round.
3. Not everyone has guessed (`voteCount < n − 1`) → **Guess**, by `players[(roundCount + voteCount) % n]`: starting just after the teller and going around.
4. Everyone has guessed → **RevealLie**, by the teller.

`_checkTurn(expected)` is called inside every write: it rejects with `"Game over"` once finished, or `"Not your turn"` if the phase or the sender is wrong.

### `startRound` / `startRoundWithStories` (Feature 1)

```solidity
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
```
- **Two ways in, same rules:** `startRound` is for stories told out loud; `startRoundWithStories` also checks each written story is 1–512 bytes and publishes them in `StoriesPublished`. Both call the private `_startRound`.
- **`msg.sender`:** whoever signed this transaction becomes the teller.
- **`Round storage round`:** a *pointer* to the stored round. Writing to `round.x` writes to the blockchain. (`memory` would be a temporary copy.)
- **Return value:** the console shows a transaction object for writes. Read `roundCount()` or the `RoundStarted` event to get the ID.

### `commitVote` (Feature 2)

```solidity
require(!round.lieRevealed, "Voting is closed");
require(msg.sender != round.teller, "Teller cannot vote");
require(guesses[roundId][msg.sender] == 0, "Already voted");
require(guess >= MIN_CHOICE && guess <= MAX_CHOICE, "Guess must be 1, 2 or 3");
_checkTurn(Phase.Guess);
guesses[roundId][msg.sender] = guess;
round.voteCount++;
emit VoteCommitted(roundId, msg.sender);
```
- **Teller cannot vote:** the teller knows the answer.
- **Already voted:** a non-zero stored guess means this wallet already guessed. Guesses can't be changed.
- **`_checkTurn`:** guesses go in seating order.
- **The event leaves out the number**, so the page doesn't show it. The number is still in the transaction's input data.

### `revealLie` (Feature 3)

```solidity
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
```
- **The key line** is the hash check. A different lie or secret gives a different hash.
- **`_checkTurn(Phase.RevealLie)`:** the teller can only reveal after every other player has guessed.
- **Scoring loop:** each guesser gives exactly one point, to themselves if right, or to the teller if fooled. `correct ? voter : round.teller` picks which address gets it.
- **Why a loop is safe here:** at most 5 players, so the loop is tiny and the gas is bounded.
- **Checks, then effects:** every `require` runs before anything changes.

### `computeHash`

```solidity
function computeHash(uint8 choice, bytes32 secret, address player) public pure returns (bytes32) {
    return keccak256(abi.encodePacked(choice, secret, player));
}
```
- **`pure`:** reads no state. It's just math.
- **`abi.encodePacked`:** glues the bytes together: 1 byte for the choice, 32 for the secret, 20 for the address. Then `keccak256` hashes them.
- **Matching in the console and page:** `ethers.solidityPackedKeccak256(["uint8","bytes32","address"], …)` does the exact same packing.

### `getWinners`

1. **Pass 1:** loop over the players, keeping track of the highest score and how many players have it.
2. **No scores yet:** if the top score is 0, return an empty list.
3. **Pass 2:** make an array of exactly that size and fill it with the top scorers.

Solidity can't grow a `memory` array, so we need the count first. That's why there are two passes. It's a `view` function, so it's free to call.

### Events and `roundExists`

```solidity
event RoundStarted(uint256 indexed roundId, address indexed teller);
event StoriesPublished(uint256 indexed roundId, string[3] stories);
event VoteCommitted(uint256 indexed roundId, address indexed voter);
event LieRevealed(uint256 indexed roundId, uint8 lie, uint256 votesCast);
event VoteScored(uint256 indexed roundId, address indexed voter, bool correct);
```
- **What events are:** logs stored with the transaction. Contracts can't read them, but apps can. The web page uses them for the stories, the activity feed and who guessed right.
- **`indexed`:** lets apps filter, for example "all events for round 5".
- **`roundExists`:** a modifier that rejects round IDs outside 1…`roundCount` with "Round does not exist". The `_;` marks where the function body runs.

---

## 3. Likely panel questions

**Why blockchain and not a database?**
A database owner can edit rows, including changing the answer or the scores. Here the lie is locked as a hash before anyone guesses, the rules (turns, one guess each, scoring) are enforced by code nobody controls, and every action is a signed, public transaction. That's the *resibo*.

**What's stored on-chain? What isn't?**
On-chain: the table, rounds (teller, lie hash, revealed flag, lie, guess count), each guess, and scores. Written stories are published in an event. Off-chain: stories told out loud, and the teller's secret until the reveal.

**Can the teller cheat?**
- *Change the lie after seeing guesses?* No. A different lie gives a different hash: "Lie does not match hash". We show this live.
- *Reveal early, before everyone guessed?* No: "Not your turn".
- *Refuse to reveal?* Yes, the game stalls. That's a known limitation; a deadline could fix it.

**Can a player cheat?**
- *Guess twice or change a guess?* No: "Already voted".
- *Guess out of turn, or guess as the teller?* No: "Not your turn", "Teller cannot vote".
- *See earlier guesses before their own turn?* **Yes, if they read the chain.** The guess is a plain number in the transaction input. The page and the events don't show it, but a block explorer or the console could. Guessing in turn order makes this matter. The fix is commit-reveal for guesses too (send a hash, reveal after the lie), at the cost of an extra transaction per player.

**Why score everything inside `revealLie`?**
One transaction scores the whole round, so nobody has to come back and reveal. Each guess gives exactly one point, so the totals always add up to the number of guesses.

**When does the game end?**
When someone reaches 3 × the number of players (6, 9, 12 or 15 points). `getTurn()` returns Finished and every write fails with "Game over". The whole final round counts, so several players can pass the target together and share the win.

**Why `require` instead of custom errors?**
The messages show up readably in the console and are clear to explain. Custom errors would save a little gas.

**What is `msg.sender`?**
The address that signed the current transaction. In the console, `c.connect(alice)` makes Alice the sender.

**`storage` vs `memory`?**
`storage` is the permanent blockchain data. `memory` is a temporary copy that disappears after the call.

**`view` / `pure` vs normal functions?**
`view` reads state and `pure` reads nothing. Neither changes state, so calling them is free and needs no transaction. Normal functions change state, so they need a signed transaction and gas.

**Why did the deploy address come out as `0x5FbD…0aa3`?**
A contract's address depends on the deployer's address and nonce. On a fresh node, account 0 deploys with nonce 0, so it's always the same address.

**Why does the node lose everything when stopped?**
`npx hardhat node` keeps the chain in memory for testing. That's why we redeploy before each demo.

**What is Ignition?**
Hardhat's deployment system. The module `ignition/modules/BroTrustMe.js` says "deploy BroTrustMe". Ignition sends the transaction, records the address in `ignition/deployments/chain-31337/deployed_addresses.json`, and avoids deploying twice.

**What is gas?**
The fee for computation and storage on Ethereum. Here we pay with free test ETH on the local node, so it costs nothing real.

**What would you change next?**
Commit-reveal for guesses, a deadline or skip for slow players, and starting a new game without redeploying.

**How do you know it works?**
There are 33 automated tests (`npx hardhat test`): every rejection, turn order, scoring, the end-game targets for 2–5 players, ties, and written stories.

---

## 4. The web page

Files in `frontend/public/`: `app.js` (wallet and button clicks), `actions.js` (sends transactions), `stories.js` (story drafts), `rounds.js` (reads rounds and events), `view.js` (draws the page), `game.js` (shared state, hashing, saved secrets). `frontend/server.js` is a small Node server with no extra packages. [PLAY.md](PLAY.md) has a click-by-click code guide.

**What does the server do?**
It serves the page; `/config.json` hands the page the contract address (from Ignition's `deployed_addresses.json`) and the ABI (from the compiled artifact); `/rpc` passes JSON-RPC calls to the Hardhat node so the page can read the chain. It only listens on `127.0.0.1`.

**Where does commit-reveal happen in the page?**
- `newSecret()` makes 32 random bytes with `ethers.randomBytes`.
- `makeHash()` uses `ethers.solidityPackedKeccak256(["uint8","bytes32","address"], …)`, exactly the contract's `computeHash`.
- Only the hash is sent with `startRound` / `startRoundWithStories`. The lie number and secret are saved in the browser's `localStorage` until the reveal.
- `revealLie` sends the saved number and secret, and the contract re-hashes and compares.

**What if the teller's secret is lost?**
The round card offers a "Backup of your secret" while the lie is hidden, and a form to type the number and secret in by hand.

**Reads vs writes?**
Reads (`getTurn`, `getRound`, `scores`, `getPlayers`, `getWinners`, and the event logs) are free calls through `/rpc`. Writes need a signer: MetaMask, or for one-laptop play one of the node's test accounts (the "Play as" button).

**How does the screen update?**
The page listens for new blocks and reloads the turn, rounds, leaderboard and activity feed from the contract and its events.

---

## 5. Practice

- Each of you should explain `revealLie` out loud, line by line, without notes, including the scoring loop.
- Each of you should explain `getTurn`: who tells in round 3 of a 4-player game, and who guesses first?
- Walk through the scoring of the demo round: why does the teller end with 1?
- Be ready to answer honestly: "Can a player see earlier guesses?"
- Run [DEMO.md](DEMO.md) from a fresh node, twice, taking turns.
- Play a game in the browser ([PLAY.md](PLAY.md)) and explain what each button sends to the contract.
