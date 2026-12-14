# Defense study guide

Every member is graded individually, and code you can't explain earns no points. **Both of you must know everything in this guide.** The split below only says who presents which part first.

| Presents first | Paul (leader) | Nicholae |
|---|---|---|
| Slides | Problem, users, why blockchain, architecture | Features, function list, scoring |
| Code | Data and structs, `roundExists`, `startRound`, `revealLie` | `commitVote`, `revealVote`, `computeHash`, `getWinners`, events |
| Demo | Start node, deploy, Setup, Feature 1 | Feature 2, rejections, Feature 3 |

---

## 1. The big idea: commit-reveal

Putting the answer on a blockchain means everyone can read it, so you can't store the lie directly. Instead:

1. **Commit:** store a *hash* of the answer. A hash is a fingerprint. You can't work backwards from it, but the same input always gives the same hash.
2. **Reveal:** later, send the real answer and the secret. The contract hashes them again and checks that it gets the same fingerprint.

Because the hash was stored first, **you can't change your answer later**: a different answer gives a different hash, and the `require` fails.

**Why the secret?** There are only 3 possible answers. Without a secret, anyone could hash 1, 2 and 3 themselves and see which one matches. A random 32-byte secret makes that impossible.

**Why the player's address in the hash?** Without it, Dave could copy Alice's vote hash from the chain, wait for Alice to reveal her guess and secret, then reveal the same thing and steal a point. With Alice's address inside the hash, Dave's reveal is hashed with *Dave's* address and doesn't match. (There's a test for exactly this.)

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

### Constants and structs

```solidity
uint8 public constant MIN_CHOICE = 1;
uint8 public constant MAX_CHOICE = 3;
```
- **What they are:** the valid story numbers.
- **`constant`:** the value is fixed at compile time and costs no storage.

```solidity
struct Round { address teller; bytes32 lieHash; bool lieRevealed; uint8 lie; uint256 voteCount; }
struct Vote  { bytes32 voteHash; bool revealed; uint8 guess; }
```
- **What a struct is:** a group of related fields, like a row in a table.
- **`lie` and `guess`:** both stay `0` until revealed. 0 is never a valid answer, so 0 means "hidden".
- **`voteHash == 0`:** means "this wallet hasn't voted".

### State variables

| Variable | Meaning |
|---|---|
| `uint256 public roundCount` | Rounds so far. Also the newest round's ID. |
| `mapping(uint256 => Round) private rounds` | Round ID → round data. Private, so it's read through `getRound` instead. |
| `mapping(uint256 => mapping(address => Vote)) public votes` | Round ID → player → that player's vote. `public` creates a free getter `votes(roundId, player)`. |
| `mapping(address => uint256) public scores` | Player → total score. |
| `mapping(address => bool) public isPlayer` + `address[] private players` | Every player once. A mapping can't be looped over, so the array lets `getWinners` loop. The mapping stops duplicates. |

**Mapping vs array:**
- A mapping is a lookup table. Every key exists and returns 0 by default, and you can't list the keys.
- An array can be looped over, but checking "is X in it?" means scanning the whole thing.
- So we use both together.

### Events

```solidity
event RoundStarted(uint256 indexed roundId, address indexed teller);
event VoteCommitted(uint256 indexed roundId, address indexed voter);
event LieRevealed(uint256 indexed roundId, uint8 lie, uint256 votesCast);
event VoteRevealed(uint256 indexed roundId, address indexed voter, uint8 guess, bool correct);
```
- **What events are:** logs stored with the transaction. Contracts can't read them, but apps can.
- **Why we have them:** the Part 2 web page listens for them to update the screen.
- **`indexed`:** lets apps filter, for example "all events for round 5".

### Modifier `roundExists`

```solidity
modifier roundExists(uint256 roundId) {
    require(roundId >= 1 && roundId <= roundCount, "Round does not exist");
    _;
}
```
- **What it does:** runs this check before the function body. The `_;` marks where the function body runs.
- **Why IDs start at 1:** round 0 doesn't exist, and an unknown ID would otherwise read an empty round.

### `startRound` (Feature 1)

```solidity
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
```
- **`external`:** can only be called from outside, by a wallet or another contract.
- **`msg.sender`:** whoever signed this transaction. That wallet becomes the teller.
- **`Round storage round`:** a *pointer* to the stored round. Writing to `round.x` writes directly to the blockchain. (`memory` would be a temporary copy, and changes to it would be lost.)
- **Empty hash check:** rejects an empty hash, because a zero hash means nothing was committed.
- **Return value:** `roundId` is returned, but the console shows a transaction object for writes. Read `roundCount()` or the `RoundStarted` event to get the ID.

### `commitVote` (Feature 2)

```solidity
require(!round.lieRevealed, "Voting is closed");
require(msg.sender != round.teller, "Teller cannot vote");
require(vote.voteHash == bytes32(0), "Already voted");
require(voteHash != bytes32(0), "Vote hash is empty");
vote.voteHash = voteHash;
round.voteCount++;
```
- **Voting is closed:** once the lie is out, new votes would be cheating.
- **Teller cannot vote:** the teller knows the answer.
- **Already voted:** one vote per wallet per round. A non-zero stored hash means this wallet already voted.
- **Empty hash:** must be non-zero, otherwise it would look like "not voted".
- **`voteCount`:** counted now, so the teller can be paid when revealing.

### `revealLie` (Feature 3)

```solidity
require(msg.sender == round.teller, "Only the teller can reveal");
require(!round.lieRevealed, "Lie already revealed");
require(lie >= MIN_CHOICE && lie <= MAX_CHOICE, "Lie must be 1, 2 or 3");
require(computeHash(lie, secret, msg.sender) == round.lieHash, "Lie does not match hash");
round.lieRevealed = true;
round.lie = lie;
scores[round.teller] += round.voteCount;
```
- **The key line** is the hash check. If the teller tries a different lie or a different secret, the hash won't match.
- **Closing voting:** setting `lieRevealed = true` both closes voting and allows players to reveal.
- **Teller's score:** the teller gets `voteCount` points up front. Each correct guess takes one back later.

### `revealVote` (Feature 3)

```solidity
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
    scores[round.teller] -= 1;
}
```
- **Order of checks:** each `require` must pass before any change is made. This is the "checks, then effects" pattern.
- **`vote.revealed = true`:** stops the same vote scoring twice.
- **Why `-= 1` can't underflow:** the teller got +1 for this exact vote in `revealLie`, and each vote can only be revealed once. Even if it somehow could underflow, 0.8.x would revert.

### `computeHash`

```solidity
function computeHash(uint8 choice, bytes32 secret, address player) public pure returns (bytes32) {
    return keccak256(abi.encodePacked(choice, secret, player));
}
```
- **`pure`:** reads no state. It's just math.
- **`public`:** the contract uses it internally, and anyone can call it for free.
- **`abi.encodePacked`:** glues the bytes together: 1 byte for the choice, 32 for the secret, 20 for the address. Then `keccak256` hashes them.
- **Matching in the console:** the console's `ethers.solidityPackedKeccak256(["uint8","bytes32","address"], …)` does the exact same packing.
- **Caution on a real network:** you'd compute the hash locally in the browser, as we do in the demo, instead of sending your secret to a node.

### `getWinners`

1. **Pass 1:** loop over the players, keeping track of the highest score and how many players have it.
2. **No scores yet:** if the top score is 0, return an empty list.
3. **Pass 2:** make an array of exactly that size and fill it with the top scorers.

Solidity can't grow a `memory` array, so we need the count before making it. That's why there are two passes. It's a `view` function, so it's free to call and costs no gas from the console.

### `_addPlayer`

- **What it does:** adds the address to `players` only the first time, using `isPlayer` to check.
- **`private`:** only the contract itself can call it.
- **Leading underscore:** a naming convention for internal helpers.

---

## 3. Likely panel questions

**Why blockchain and not a database?**
A database owner can edit rows, including changing the answer or the scores. Here the lie is locked as a hash before voting, the rules are enforced by code that nobody controls, and every action is publicly verifiable. That's the *resibo*.

**What's stored on-chain? What isn't?**
On-chain: rounds (teller, lie hash, revealed flag, lie, vote count), hidden votes, scores and players. Off-chain: the stories, which are spoken out loud, and the secrets, which only the teller and each voter hold until they reveal.

**Can the teller cheat?**
- *Change the lie after seeing votes?* No. A different lie gives a different hash, and the reveal fails with "Lie does not match hash". We show this live.
- *See the votes first?* No. Votes are hashes until revealed, and players only reveal after the lie is out.
- *Refuse to reveal?* Yes, that round is just never scored. That's a known limitation. A deadline could fix it in a later part.

**Can a player cheat?**
- *Vote twice?* No: "Already voted".
- *Switch to the right answer after the lie is revealed?* No. Their hash was locked, so it fails with "Guess does not match hash".
- *Copy someone's vote?* No, because the address is inside the hash.
- *See other votes before voting?* No, they're hashes.

**Why does the teller get points up front and lose them later?**
Fooled players have no reason to reveal a wrong guess. If the teller had to wait for them, it might never get its points. If there were a separate "finalize" step, the teller could call it before anyone revealed. So the teller is paid per vote immediately, and each correct reveal takes 1 back. The net result is +1 per player fooled.

**What happens to a fooled player who never reveals?**
Nothing. They'd score 0 either way, and the teller already got the point for fooling them.

**Why `require` instead of custom errors?**
The messages show up readably in the console and are clear to explain. Custom errors would save a little gas, and they'd be an easy future change.

**What is `msg.sender`?**
The address that signed the current transaction. In the console, `c.connect(alice)` makes Alice the sender.

**`storage` vs `memory`?**
`storage` is the permanent blockchain data. `memory` is a temporary copy that disappears after the call. We use `storage` pointers when we want our changes saved.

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

**What would you change for Part 2 and Part 3?**
Part 2 is a web page where ethers.js makes the secret and hash in the browser and MetaMask signs the transactions, with events updating the screen. Later possibilities are a reveal deadline, hiding *who* voted, and named players.

**How do you know it works?**
There are 27 automated tests (`npx hardhat test`). They cover a full two-round game, scoring, ties, every rejection, and the vote-copy attack.

---

## 4. The web page (Part 2)

Files: `frontend/public/app.js` (all the game logic in the browser), `index.html`, `style.css`, and `frontend/server.js` (a ~100-line Node server with no extra packages).

**What does the server do?**
Three things: it serves the page; `/config.json` hands the page the contract address (read from Ignition's `deployed_addresses.json`) and the ABI (from the compiled artifact); `/rpc` passes JSON-RPC calls to the Hardhat node so the page can read the chain. It only listens on `127.0.0.1`.

**Where does commit-reveal happen in the page?**
- `newSecret()` makes 32 random bytes with `ethers.randomBytes`.
- `makeHash()` uses `ethers.solidityPackedKeccak256(["uint8","bytes32","address"], …)`, exactly the contract's `computeHash`.
- Only the hash is sent (`startRound` / `commitVote`). The number and secret are saved in the browser's `localStorage` until it's time to reveal.
- To reveal, the page sends the saved number and secret (`revealLie` / `revealVote`), and the contract re-hashes and compares.

**What if the secret is lost (other browser, cleared data)?**
Each round card has a "Backup of your secret" while it's still hidden. If the page can't find a saved secret, it shows a form to type the number and secret in by hand.

**How does the page know a saved secret is still good?**
For a vote it recomputes the hash and compares it with `votes(roundId, me).voteHash` on-chain. For a lie it checks that the saved `startRound` transaction exists on this node and was sent by this account. After a node restart the old secrets fail these checks and are ignored.

**Reads vs writes?**
Reads (`roundCount`, `getRound`, `votes`, `scores`, `getPlayers`, `getWinners`, and the event logs) are free calls through `/rpc`. Writes need a signer: MetaMask (`BrowserProvider.getSigner()`) or, for one-laptop play, one of the node's unlocked test accounts (`JsonRpcProvider.getSigner(address)`).

**How does the screen update?**
The page listens for new blocks (`provider.on("block")`) and reloads the round list, the leaderboard and the activity feed. The feed and the per-round "who guessed what" come from the four events.

**How are errors shown?**
The page pulls the contract's `require` message out of the error, so a wrong reveal shows "Guess does not match hash", just like in the console.

---

## 5. Practice

- Each of you should explain `revealVote` out loud, line by line, without notes.
- Each of you should walk through the scoring of the demo round: why does the teller end with 1?
- Run [DEMO.md](DEMO.md) from a fresh node, twice, taking turns.
- Play a round in the browser ([PLAY.md](PLAY.md)) and explain what each button sends to the contract.
