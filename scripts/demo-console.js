// Bro, Trust Me: console demo
// Paste these lines into:  npx hardhat console --network localhost
// (or run them all at once:  npx hardhat console --network localhost < scripts/demo-console.js)
// Replace the address below if your deployment printed a different one.

// ---------- Setup ----------
const c = await ethers.getContractAt("BroTrustMe", "0x5FbDB2315678afecb367f032d93F642f64180aa3")
const [teller, alice, bob, carol] = await ethers.getSigners()
const hash = (choice, secret, addr) => ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, addr])
const newSecret = () => ethers.hexlify(ethers.randomBytes(32))

// ---------- Feature 1: Lock the lie (teller says story #3 is the lie) ----------
const tellerSecret = newSecret()
await c.connect(teller).startRound(hash(3, tellerSecret, teller.address))
await c.roundCount()
await c.getRound(1)

// ---------- Feature 2: Cast hidden votes ----------
const aliceSecret = newSecret()
const bobSecret = newSecret()
const carolSecret = newSecret()
await c.connect(alice).commitVote(1, hash(3, aliceSecret, alice.address))
await c.connect(bob).commitVote(1, hash(3, bobSecret, bob.address))
await c.connect(carol).commitVote(1, hash(1, carolSecret, carol.address))
await c.votes(1, alice.address)
await c.getRound(1)

// Rejections (each should fail with a clear message)
await c.connect(teller).commitVote(1, hash(1, newSecret(), teller.address)).catch(e => e.message)
await c.connect(alice).commitVote(1, hash(2, newSecret(), alice.address)).catch(e => e.message)
await c.connect(teller).revealLie(1, 1, tellerSecret).catch(e => e.message)

// ---------- Feature 3: Reveal and score ----------
await c.connect(teller).revealLie(1, 3, tellerSecret)
await c.scores(teller.address)
await c.connect(alice).revealVote(1, 3, aliceSecret)
await c.connect(bob).revealVote(1, 3, bobSecret)
await c.connect(carol).revealVote(1, 1, carolSecret)

// Scores: teller 1 (fooled carol), alice 1, bob 1, carol 0
await c.scores(teller.address)
await c.scores(alice.address)
await c.scores(bob.address)
await c.scores(carol.address)
await c.getWinners()
await c.getPlayers()
