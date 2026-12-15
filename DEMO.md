# Live demo script

Rehearse this at least twice. Every step was run and checked on a fresh contract.

**Story for the demo:** four players at the table: the teller (account 0), Alice, Bob and Carol. The teller says story **3** is the lie. Alice and Bob guess 3 (correct). Carol guesses 1 (fooled).

## 0. Before the defense

- Node 24 LTS: `node --version` should print `v24.x`.
- In the project folder: `npm install` (only needed once per laptop).
- `npx hardhat test` should show **33 passing**.
- Have two terminals open in the project folder.

## 1. Start the local node (terminal 1)

```powershell
npx hardhat node
```

It prints 20 test accounts with 10,000 test ETH each. **Leave it running.** If you stop it, everything resets and you must deploy again.

## 2. Deploy with Ignition (terminal 2)

```powershell
npx hardhat ignition deploy ./ignition/modules/BroTrustMe.js --network localhost
```

Expected output ends with:

```
BroTrustMeModule#BroTrustMe - 0x5FbDB2315678afecb367f032d93F642f64180aa3
```

**Record this address.** On a fresh node it is always `0x5FbDB2315678afecb367f032d93F642f64180aa3`, because it depends only on the deployer (account 0) and its nonce (0). Ignition also saves it in `ignition/deployments/chain-31337/deployed_addresses.json`.

Run the deploy **once** per node start. Don't add `--reset` for the demo: that deploys a second copy at a different address.

## 3. Open the console (terminal 2)

```powershell
npx hardhat console --network localhost
```

Paste the commands below **one block at a time** and explain each one as you go. They are also in [`scripts/demo-console.js`](scripts/demo-console.js).

### Setup

```js
const c = await ethers.getContractAt("BroTrustMe", "0x5FbDB2315678afecb367f032d93F642f64180aa3")
const [teller, alice, bob, carol] = await ethers.getSigners()
const hash = (choice, secret, addr) => ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, addr])
const newSecret = () => ethers.hexlify(ethers.randomBytes(32))
```

- `c` is the deployed contract.
- The four signers are test accounts 0–3.
- `hash` builds the same hash the contract checks.
- `newSecret` makes a random 32-byte secret.

### Feature 0: Set up the table

```js
await c.connect(teller).startGame([teller, alice, bob, carol])
await c.getPlayers()
await c.winningScore()
await c.getTurn()
```

| Command | Expect |
|---|---|
| `startGame` | A transaction object. The first player in the list must be the one sending it. |
| `getPlayers()` | The 4 addresses, in turn order |
| `winningScore()` | `12n` (3 × 4 players) |
| `getTurn()` | `[1n, tellerAddress]`: phase 1 = Tell, and it's the teller's turn |

### Feature 1: Lock the lie

```js
const tellerSecret = newSecret()
await c.connect(teller).startRound(hash(3, tellerSecret, teller.address))
await c.roundCount()
await c.getRound(1)
await c.getTurn()
```

| Command | Expect |
|---|---|
| `startRound` | A transaction object |
| `roundCount()` | `1n` |
| `getRound(1)` | `[tellerAddress, false, 0n, 0n]`: not revealed, lie hidden as 0, 0 guesses |
| `getTurn()` | `[2n, aliceAddress]`: phase 2 = Guess, Alice (the player after the teller) goes first |

### Feature 2: Lock the guesses (in turn)

```js
await c.connect(alice).commitVote(1, 3)
await c.connect(bob).commitVote(1, 3)
await c.connect(carol).commitVote(1, 1)
await c.getRound(1)
await c.getTurn()
```

| Command | Expect |
|---|---|
| `getRound(1)` | `[…, false, 0n, 3n]`: 3 guesses, lie still hidden |
| `getTurn()` | `[3n, tellerAddress]`: phase 3 = RevealLie, the teller's turn |

### Show that the rules are enforced

```js
await c.connect(teller).commitVote(1, 1).catch(e => e.message)
await c.connect(alice).commitVote(1, 2).catch(e => e.message)
await c.connect(teller).revealLie(1, 1, tellerSecret).catch(e => e.message)
```

| Attempt | Reverts with |
|---|---|
| Teller guesses in own round | `'Teller cannot vote'` |
| Alice tries to change her guess | `'Already voted'` |
| Teller tries to change the lie to 1 | `'Lie does not match hash'` |

Optional, if the panel asks about turns: Bob guessing before Alice, or the teller revealing before Carol has guessed, both fail with `'Not your turn'`.

### Feature 3: Reveal and score

```js
await c.connect(teller).revealLie(1, 3, tellerSecret)
await c.scores(teller.address)
await c.scores(alice.address)
await c.scores(bob.address)
await c.scores(carol.address)
await c.getWinners()
await c.getTurn()
```

One transaction scores the whole round: each guess gives 1 point, to the guesser if right or to the teller if fooled.

| Command | Expect | Why |
|---|---|---|
| `scores(teller)` | `1n` | fooled 1 (Carol) |
| `scores(alice)` | `1n` | correct |
| `scores(bob)` | `1n` | correct |
| `scores(carol)` | `0n` | fooled |
| `getWinners()` | `[[teller, alice, bob], 1n]` | three-way tie at 1 |
| `getTurn()` | `[1n, aliceAddress]` | round 2: Alice tells next |

## Quick run (backup or rehearsal check)

To check that everything works before the defense, or as a backup if pasting goes wrong, run the whole round in one command (terminal 2, after steps 1 and 2):

```powershell
npm run demo
```

It runs [`scripts/run-demo.js`](scripts/run-demo.js): it sets up the four-player table if needed, plays one round with the same story, shows the three rejections, and prints the scores. Run again on the same node, it plays the next round with the next teller, and the scores add up.

For the defense itself, use the console (step 3): the panel wants to see you type and explain each call.

## If something goes wrong

| Problem | Fix |
|---|---|
| `could not decode result data` (`BAD_DATA`) on a read call | The node was restarted after deploying. Deploy again (step 2). |
| `ECONNREFUSED 127.0.0.1:8545` | Terminal 1's node isn't running. Start it (step 1). |
| A `const` name is "already declared" | You pasted a block twice. Use the existing variable, or exit the console (`.exit`) and start again from Setup. |
| `'Game already started'` | `startGame` already ran on this deployment (maybe through `npm run demo` or the web page). Restart the node and deploy again for a clean demo. |
| `'Not your turn'` | Run `await c.getTurn()` to see the phase and whose turn it is. |
| Deploy printed a different address | Use the printed address in the Setup line. |

Only test accounts are used. Never paste a real private key or seed phrase anywhere in this project.
