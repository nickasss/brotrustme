# Live demo script

Rehearse this at least twice. Every step was run and checked on a real local node.

**Story for the demo:** the teller (account 0) says story **#3** is the lie. Alice and Bob guess #3 (correct). Carol guesses #1 (fooled).

## 0. Before the defense

- Node 24 LTS: `node --version` should print `v24.x`.
- In the project folder: `npm install` (only needed once per laptop).
- `npx hardhat test` should show **27 passing**.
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

Run the deploy **once** per node start. Don't add `--reset`: that deploys a second copy at a different address.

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

### Feature 1: Lock the lie

```js
const tellerSecret = newSecret()
await c.connect(teller).startRound(hash(3, tellerSecret, teller.address))
await c.roundCount()
await c.getRound(1)
```

| Command | Expect |
|---|---|
| `startRound` | A transaction object (writes return a transaction) |
| `roundCount()` | `1n` |
| `getRound(1)` | `[tellerAddress, false, 0n, 0n]`: not revealed, lie hidden as 0, 0 votes |

### Feature 2: Cast hidden votes

```js
const aliceSecret = newSecret()
const bobSecret = newSecret()
const carolSecret = newSecret()
await c.connect(alice).commitVote(1, hash(3, aliceSecret, alice.address))
await c.connect(bob).commitVote(1, hash(3, bobSecret, bob.address))
await c.connect(carol).commitVote(1, hash(1, carolSecret, carol.address))
await c.votes(1, alice.address)
await c.getRound(1)
```

| Command | Expect |
|---|---|
| `votes(1, alice.address)` | `[0x…(some hash), false, 0n]`: only a hash is stored, and the guess is still hidden. The hash differs every run because the secret is random. |
| `getRound(1)` | `[…, false, 0n, 3n]`: 3 votes |

### Show that the rules are enforced

```js
await c.connect(teller).commitVote(1, hash(1, newSecret(), teller.address)).catch(e => e.message)
await c.connect(alice).commitVote(1, hash(2, newSecret(), alice.address)).catch(e => e.message)
await c.connect(teller).revealLie(1, 1, tellerSecret).catch(e => e.message)
```

| Attempt | Reverts with |
|---|---|
| Teller votes in own round | `'Teller cannot vote'` |
| Alice votes twice | `'Already voted'` |
| Teller tries to change the lie to #1 | `'Lie does not match hash'` |

### Feature 3: Reveal and score

```js
await c.connect(teller).revealLie(1, 3, tellerSecret)
await c.scores(teller.address)
```

The teller's score is `3n` (+1 for each of the 3 votes). Voting is now closed.

```js
await c.connect(alice).revealVote(1, 3, aliceSecret)
await c.connect(bob).revealVote(1, 3, bobSecret)
await c.connect(carol).revealVote(1, 1, carolSecret)
```

```js
await c.scores(teller.address)
await c.scores(alice.address)
await c.scores(bob.address)
await c.scores(carol.address)
await c.getWinners()
await c.getPlayers()
```

| Command | Expect | Why |
|---|---|---|
| `scores(teller)` | `1n` | 3 votes − 2 correct = fooled 1 (Carol) |
| `scores(alice)` | `1n` | correct |
| `scores(bob)` | `1n` | correct |
| `scores(carol)` | `0n` | fooled |
| `getWinners()` | `[[teller, alice, bob], 1n]` | three-way tie at 1 |
| `getPlayers()` | 4 addresses | everyone who played |

## Quick run (backup or rehearsal check)

To check that everything works before the defense, or as a backup if pasting goes wrong, run the whole round in one command (terminal 2, after steps 1 and 2):

```powershell
npm run demo
```

It runs [`scripts/run-demo.js`](scripts/run-demo.js): the same story, the three rejections, and the scores, with a label on each result. Expected ending:

```
teller (0xf39Fd6…)                 1
alice (0x709979…)                  1
bob (0x3C44Cd…)                    1
carol (0x90F79b…)                  0
getWinners top score               1
```

It starts a new round each time, so it works even after you've used the console. Scores add up across rounds, though, so for exactly these numbers run it on a fresh node. For the defense itself, use the console (step 3): the panel wants to see you type and explain each call.

## If something goes wrong

| Problem | Fix |
|---|---|
| `could not decode result data` (`BAD_DATA`) on a read call | The node was restarted after deploying. Deploy again (step 2). |
| `ECONNREFUSED 127.0.0.1:8545` | Terminal 1's node isn't running. Start it (step 1). |
| A `const` name is "already declared" | You pasted a block twice. Use the existing variable, or exit the console (`.exit`) and start again from Setup. |
| Deploy printed a different address | Use the printed address in the Setup line. |
| `Already voted` / `Lie already revealed` on the real steps | You've already run that step. Start a new round with `startRound` and use round `2`. |

Only test accounts are used. Never paste a real private key or seed phrase anywhere in this project.
