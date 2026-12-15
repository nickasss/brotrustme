# Play in the browser

The web page lets everyone play without typing console commands. The page makes the secret and hash with ethers.js, MetaMask signs, and the contract checks.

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

## 2. Choose players

Select 2 to 5 names in turn order and press **Start game**. The first player starts as teller. The lineup stays fixed for this deployment. To choose a new lineup, run `npm run deploy -- --reset` on the local node and reload the page. This deploys a new game with fresh scores.

The top right has two ways to play:

| Option | When to use it |
|---|---|
| **Connect MetaMask** | Each player on their own browser with MetaMask. This is the real dApp flow. |
| **or play as: test account** | Everyone on one laptop. The page sends as one of the node's test accounts, so no MetaMask is needed. Use **Play as** to hand over each turn. |

### MetaMask setup (once per browser)

1. Install MetaMask and make a new wallet just for this. Never use a wallet that holds real money.
2. Click **Connect MetaMask**. The page asks MetaMask to add and switch to **Hardhat Local** (chain 31337, `http://127.0.0.1:8545`). Approve both.
3. Import a test account: in MetaMask choose **Add account → Import account** and paste one of the private keys printed by `npx hardhat node` (Account 1, 2 and so on). Those keys are public test keys with fake ETH. Never paste a real private key or seed phrase.

## 3. Play a round

1. **Teller:** write and edit three stories, or leave all three blank to play aloud. Drafts stay in this browser per account. Starting a written round publishes the text in a public StoriesPublished event on the local chain. Use fictional examples and avoid personal information. The text is fixed for that round. Use **Edit as new round** to revise your own stories for another game. Pick the lie (1, 2 or 3) and press **Lock the lie and start a round**.
2. **Everyone else:** in order starting after the teller, switch to your account, pick your guess in that round, and press **Lock my guess**. The page hides your choice. The number is visible in local blockchain transactions.
3. **Teller:** when everyone has guessed, press **Reveal the lie and score**. Each correct guess earns one point. The teller gets one point per friend fooled. The scores update together without any further action from voters.

The game ends when anyone reaches or passes **3 points per player in the lineup**. The targets are 6, 9, 12 and 15 points for 2, 3, 4 and 5 players respectively. The whole round counts. The highest score wins and tied leaders share the win.

If nobody reaches the target, the next player becomes teller immediately. The order wraps back to the first player. Everyone must finish their turn before play can continue.

The leaderboard crowns the top score (ties share the crown), and the activity feed lists every event.

The teller's secret stays in this browser. MetaMask tellers can open a **Backup of your secret** while your answer is still hidden. If you switch browsers, the round shows a form where you type the number and secret to reveal.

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

## Code guide for the prelim defense

Start in frontend/public. Follow one click from the page to the contract.

1. app.js connects the wallet and routes button clicks.
2. stories.js reads the three fields and saves a separate browser draft for each account.
3. actions.js hashes the selected number, a random secret and the teller address. It calls startRound for spoken stories or startRoundWithStories for written ones.
4. contracts/BroTrustMe.sol opens a round. Written text goes into a public StoriesPublished event. Only the answer stays hidden until reveal. The contract checks the answer against the hash, not whether the stories are true.
5. rounds.js matches events to round IDs. view.js draws the stories, guesses and scores.
6. game.js contains shared state, display names, hashing and local secret storage.

Use test accounts only. People sharing a browser profile can access its stored data, including drafts and secrets. Use separate profiles for private play.
