# Bro, Trust Me

*Two truths. One lie. May resibo.*

A two-truths-one-lie party game on Ethereum. One friend tells three stories, and everyone else tries to catch the lie. The teller commits to a hidden lie. Everyone else locks one guess in turn. The contract scores the entire round when the teller reveals the lie. The page hides guess numbers, but the local blockchain records them in transaction inputs.

SE 4234 / SE 4244 Cryptography / Blockchain · Mini-dApp · Group **SUMAN**: Paul Andrei Ardiente (leader), Nicholae Sara

## Docs

- [PLAN.md](PLAN.md): problem, users, why blockchain, on-chain data, roles, function list, architecture
- [DEMO.md](DEMO.md): live demo script (node → deploy → console)
- [DEFENSE.md](DEFENSE.md): code walkthrough and likely panel questions
- [PLAY.md](PLAY.md): play in the browser (web page + MetaMask)
- [docs/BroTrustMe-Plan.pdf](docs/BroTrustMe-Plan.pdf): the plan as a PDF

## Quick start

Requires Node.js 24 LTS.

```powershell
npm install
npx hardhat compile
npx hardhat test
```

Run locally (two terminals):

```powershell
npx hardhat node
```

```powershell
npx hardhat ignition deploy ./ignition/modules/BroTrustMe.js --network localhost
npx hardhat console --network localhost
```

Then follow [DEMO.md](DEMO.md), or run `npm run demo` to play a whole round in one go.

### Play in the browser

With the node running and the contract deployed:

```powershell
npm run ui
```

Open http://localhost:3000, connect MetaMask or pick a test account, and play. See [PLAY.md](PLAY.md).

## Layout

| Path | What |
|---|---|
| `contracts/BroTrustMe.sol` | The contract |
| `ignition/modules/BroTrustMe.js` | Ignition deployment module |
| `test/BroTrustMe.js`, `test/Stories.js` | 33 tests |
| `scripts/demo-console.js` | Console demo commands |
| `scripts/run-demo.js` | One-shot demo (`npm run demo`) |
| `frontend/server.js` | Small local web server for the page (`npm run ui`) |
| `frontend/public/` | The game page: `index.html`, `style.css`, and the scripts `app.js`, `actions.js`, `game.js`, `rounds.js`, `stories.js`, `view.js` |
| `docs/BroTrustMe-Plan.pdf` | The plan as a PDF (source: `docs/plan.html`) |

Test accounts only. Never commit or share a real private key or seed phrase.
