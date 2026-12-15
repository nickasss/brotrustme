// Bro, Trust Me: one-shot demo
// Plays one full round (the same story as DEMO.md) and prints each result.
// Needs the local node running and the contract deployed (DEMO.md steps 1 and 2).
// Run with:  npm run demo
// Run on a fresh game or repeat with the same four players in rotating roles.
// Set BTM_ADDRESS if your deployment printed a different address.
const { ethers } = require("hardhat");

const ADDRESS = process.env.BTM_ADDRESS || require("../ignition/deployments/chain-31337/deployed_addresses.json")["BroTrustMeModule#BroTrustMe"];

async function main() {
  const c = await ethers.getContractAt("BroTrustMe", ADDRESS);
  const seats = (await ethers.getSigners()).slice(0, 4);
  const roster = await c.getPlayers();
  if (!roster.length) await (await c.startGame(seats)).wait();
  else if (roster.length !== 4 || roster.some((address, i) => address !== seats[i].address))
    throw new Error("The demo needs its own four-player game.");
  const offset = Number(await c.roundCount() % 4n);
  const [teller, alice, bob, carol] = seats.slice(offset).concat(seats.slice(0, offset));
  const hash = (choice, secret, addr) =>
    ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, addr]);
  const newSecret = () => ethers.hexlify(ethers.randomBytes(32));
  const show = (label, value) => console.log(label.padEnd(34), value);
  const send = async (p) => (await p).wait();

  console.log("\n=== Feature 1: Lock the lie (teller says story 3 is the lie) ===");
  const tellerSecret = newSecret();
  await send(c.connect(teller).startRound(hash(3, tellerSecret, teller.address)));
  const id = await c.roundCount();
  show("roundCount", id.toString());
  const r = await c.getRound(id);
  show("getRound teller", r.teller);
  show("getRound lieRevealed", r.lieRevealed);

  console.log("\n=== Feature 2: Lock guesses ===");
  await send(c.connect(alice).commitVote(id, 3));
  await send(c.connect(bob).commitVote(id, 3));
  await send(c.connect(carol).commitVote(id, 1));
  show("alice, bob guess 3, carol 1", "guesses locked");
  show("voteCount", (await c.getRound(id)).voteCount.toString());

  console.log("\n=== Rejections ===");
  const fail = async (label, p) => {
    try { await send(p); show(label, "NOT rejected?!"); }
    catch (e) { show(label, (e.message.match(/'([^']+)'/) || [, e.message])[1]); }
  };
  await fail("teller votes in own round", c.connect(teller).commitVote(id, 1));
  await fail("alice votes twice", c.connect(alice).commitVote(id, 2));
  await fail("teller reveals wrong lie", c.connect(teller).revealLie(id, 1, tellerSecret));

  console.log("\n=== Feature 3: Reveal and score ===");
  await send(c.connect(teller).revealLie(id, 3, tellerSecret));
  show("teller score after revealLie", (await c.scores(teller.address)).toString());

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
