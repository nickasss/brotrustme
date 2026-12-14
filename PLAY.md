# Play in the browser

The web page lets everyone play without typing console commands. It's the Part 2 front end: the page makes the secret and hash with ethers.js, MetaMask signs, and the contract checks.

## 1. Start everything

Three terminals in the project folder:

```powershell
npx hardhat node
```

```powershell
npm run deploy
```

```powershell
npm run ui
```

Open **http://localhost:3000**.

The page finds the contract address by itself (from Ignition's `deployed_addresses.json`). If the node is restarted, run `npm run deploy` again and reload the page.

## 2. Choose who you are

The top right has two ways to play:

| Option | When to use it |
|---|---|
| **Connect MetaMask** | Each player on their own browser with MetaMask. This is the real dApp flow. |
| **or play as: test account** | Everyone on one laptop. The page sends as one of the node's test accounts, so no MetaMask is needed. Switch accounts between turns. |

### MetaMask setup (once per browser)

1. Install MetaMask and make a new wallet just for this. Never use a wallet that holds real money.
2. Click **Connect MetaMask**. The page asks MetaMask to add and switch to **Hardhat Local** (chain 31337, `http://127.0.0.1:8545`). Approve both.
3. Import a test account: in MetaMask choose **Add account → Import account** and paste one of the private keys printed by `npx hardhat node` (Account #1, #2 and so on). Those keys are public test keys with fake ETH. Never paste a real private key or seed phrase.

## 3. Play a round

1. **Teller:** tell three stories out loud. Pick the lie (1, 2 or 3) and press **Lock the lie and start a round**.
2. **Everyone else:** switch to your account, pick your guess in that round, and press **Lock my guess**. Your guess is shown to you, but only its hash is on-chain.
3. **Teller:** when everyone has guessed, press **Reveal the lie**. Voting closes.
4. **Everyone else:** press **Reveal my guess**. Correct guesses get +1. The teller keeps +1 for each friend fooled.

The leaderboard crowns the top score (ties share the crown), and the activity feed lists every event.

Secrets are kept in this browser. Each round shows a **Backup of your secret** while your answer is still hidden. If you switch browsers, the round shows a form where you type the number and secret to reveal.

## If something goes wrong

| Problem | Fix |
|---|---|
| "The Hardhat node isn't running" | Start it: `npx hardhat node`. |
| "No contract at … on this node" | The node was restarted. Run `npm run deploy` and reload. |
| "No deployment found" | Run `npm run deploy` (the node must be running). |
| MetaMask says the nonce is too high, or transactions hang after a node restart | In MetaMask: **Settings → Advanced → Clear activity tab data**, then try again. |
| MetaMask is on another network | Click **Connect MetaMask** again; it switches to Hardhat Local. |
| Port 3000 is busy | Start the page on another port: `$env:PORT = '3001'; npm run ui` |

Test accounts only. Never paste a real private key or seed phrase anywhere in this project.
