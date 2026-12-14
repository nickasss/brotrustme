// Bro, Trust Me: one-shot demo
// Plays one full round (the same story as DEMO.md) and prints each result.
// Needs the local node running and the contract deployed (DEMO.md steps 1 and 2).
// Run with:  npm run demo
// Each run starts a new round, so it can be run again on the same node,
// but scores add up across rounds (a second run shows 2, 2, 2, 0).
// Set BTM_ADDRESS if your deployment printed a different address.
const { ethers } = require("hardhat");

const ADDRESS = process.env.BTM_ADDRESS || "0x5FbDB2315678afecb367f032d93F642f64180aa3";

async function main() {
  const c = await ethers.getContractAt("BroTrustMe", ADDRESS);
  const [teller, alice, bob, carol] = await ethers.getSigners();
  const hash = (choice, secret, addr) =>
    ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, addr]);
  const newSecret = () => ethers.hexlify(ethers.randomBytes(32));
  const show = (label, value) => console.log(label.padEnd(34), value);
  const send = async (p) => (await p).wait();

  console.log("\n=== Feature 1: Lock the lie (teller says story #3 is the lie) ===");
  const tellerSecret = newSecret();
  await send(c.connect(teller).startRound(hash(3, tellerSecret, teller.address)));
  const id = await c.roundCount();
  show("roundCount", id.toString());
  const r = await c.getRound(id);
  show("getRound teller", r.teller);
  show("getRound lieRevealed", r.lieRevealed);

  console.log("\n=== Feature 2: Cast hidden votes ===");
  const aliceSecret = newSecret(), bobSecret = newSecret(), carolSecret = newSecret();
  await send(c.connect(alice).commitVote(id, hash(3, aliceSecret, alice.address)));
  await send(c.connect(bob).commitVote(id, hash(3, bobSecret, bob.address)));
  await send(c.connect(carol).commitVote(id, hash(1, carolSecret, carol.address)));
  show("alice, bob guess #3; carol #1", "votes committed as hashes");
  const v = await c.votes(id, alice.address);
  show("votes(alice).voteHash", v.voteHash);
  show("votes(alice).revealed", v.revealed);
  show("voteCount", (await c.getRound(id)).voteCount.toString());

  console.log("\n=== Rejections ===");
  const fail = async (label, p) => {
    try { await send(p); show(label, "NOT rejected?!"); }
    catch (e) { show(label, (e.message.match(/'([^']+)'/) || [, e.message])[1]); }
  };
  await fail("teller votes in own round", c.connect(teller).commitVote(id, hash(1, newSecret(), teller.address)));
  await fail("alice votes twice", c.connect(alice).commitVote(id, hash(2, newSecret(), alice.address)));
  await fail("teller reveals wrong lie", c.connect(teller).revealLie(id, 1, tellerSecret));

  console.log("\n=== Feature 3: Reveal and score ===");
  await send(c.connect(teller).revealLie(id, 3, tellerSecret));
  show("teller score after revealLie", (await c.scores(teller.address)).toString());
  await send(c.connect(alice).revealVote(id, 3, aliceSecret));
  await send(c.connect(bob).revealVote(id, 3, bobSecret));
  await send(c.connect(carol).revealVote(id, 1, carolSecret));

  console.log("\n=== Final scores ===");
  for (const [name, s] of [["teller", teller], ["alice", alice], ["bob", bob], ["carol", carol]]) {
    show(`${name} (${s.address.slice(0, 8)}…)`, (await c.scores(s.address)).toString());
  }
  const [winners, top] = await c.getWinners();
  show("getWinners top score", top.toString());
  winners.forEach((w) => show("  winner", w));
  show("getPlayers count", (await c.getPlayers()).length);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
