const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { expect } = require("chai");
const { ethers } = require("hardhat");

// Same hash the contract uses: keccak256(abi.encodePacked(uint8, bytes32, address))
function makeHash(choice, secret, address) {
  return ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, address]);
}

// A readable 32-byte secret for tests. In the real game use ethers.randomBytes(32).
function secretOf(word) {
  return ethers.id(word);
}

describe("BroTrustMe", function () {
  async function deployFixture() {
    const [teller, alice, bob, carol, dave] = await ethers.getSigners();
    const game = await ethers.deployContract("BroTrustMe");
    return { game, teller, alice, bob, carol, dave };
  }

  // A round where the lie is 3 and alice, bob and carol have voted.
  // alice and bob guess 3 (correct), carol guesses 1 (fooled).
  async function roundWithVotesFixture() {
    const f = await deployFixture();
    const { game, teller, alice, bob, carol } = f;

    await game.startGame([teller, alice, bob, carol]);
    const lie = 3;
    const tellerSecret = secretOf("teller-secret");
    await game.connect(teller).startRound(makeHash(lie, tellerSecret, teller.address));

    await game.connect(alice).commitVote(1, 3);
    await game.connect(bob).commitVote(1, 3);
    await game.connect(carol).commitVote(1, 1);
    return { ...f, lie, tellerSecret };
  }

  describe("Deployment", function () {
    it("starts with no rounds, no players and no winners", async function () {
      const { game } = await loadFixture(deployFixture);
      expect(await game.roundCount()).to.equal(0);
      expect(await game.getPlayers()).to.deep.equal([]);
      const [winners, topScore] = await game.getWinners();
      expect(winners).to.deep.equal([]);
      expect(topScore).to.equal(0);
    });

    it("computeHash matches the hash made off-chain with ethers", async function () {
      const { game, alice } = await loadFixture(deployFixture);
      const secret = secretOf("x");
      expect(await game.computeHash(2, secret, alice.address)).to.equal(makeHash(2, secret, alice.address));
    });
  });

  describe("Feature 1: startRound (lock the lie)", function () {
    it("creates a round with the caller as teller", async function () {
      const { game, teller } = await loadFixture(deployFixture);
      const [, second] = await ethers.getSigners();
      await game.startGame([teller, second]);
      const hash = makeHash(2, secretOf("s"), teller.address);

      await expect(game.connect(teller).startRound(hash))
        .to.emit(game, "RoundStarted")
        .withArgs(1, teller.address);

      expect(await game.roundCount()).to.equal(1);
      const round = await game.getRound(1);
      expect(round.teller).to.equal(teller.address);
      expect(round.lieRevealed).to.equal(false);
      expect(round.lie).to.equal(0);
      expect(round.voteCount).to.equal(0);
      expect(await game.getPlayers()).to.deep.equal([teller.address, second.address]);
    });

    it("rejects an empty hash", async function () {
      const { game } = await loadFixture(deployFixture);
      await expect(game.startRound(ethers.ZeroHash)).to.be.revertedWith("Lie hash is empty");
    });

    it("requires a unique roster of two to five players before play", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      const accounts = await ethers.getSigners();
      await expect(game.startRound(secretOf("a"))).to.be.revertedWith("Not your turn");
      for (const size of [0, 1, 6])
        await expect(game.startGame(accounts.slice(0, size))).to.be.revertedWith("Choose 2 to 5 players");
      for (const invalid of [teller, ethers.ZeroAddress])
        await expect(game.startGame([teller, invalid])).to.be.revertedWith("Invalid or duplicate player");
      await expect(game.connect(alice).startGame([teller, alice])).to.be.revertedWith("First player must start");
      await game.startGame(accounts.slice(0, 5));
      await expect(game.startGame([teller, alice])).to.be.revertedWith("Game already started");
    });

    it("enforces each turn and wraps around after five tellers", async function () {
      const { game } = await loadFixture(deployFixture);
      const accounts = await ethers.getSigners();
      const seat = i => accounts[i % 5];
      const secret = secretOf("turn");
      const hash = i => makeHash(1, secret, seat(i).address);
      await game.startGame(accounts.slice(0, 5));
      for (let i = 0; i < 5; i++) {
        const id = i + 1;
        const teller = game.connect(seat(i));
        await expect(game.connect(seat(id)).startRound(hash(id))).to.be.revertedWith("Not your turn");
        await teller.startRound(hash(i));
        await expect(teller.startRound(hash(i))).to.be.revertedWith("Not your turn");
        await expect(teller.revealLie(id, 1, secret)).to.be.revertedWith("Not your turn");
        for (const wrong of [accounts[5], seat(id + 1)])
          await expect(game.connect(wrong).commitVote(id, 1)).to.be.revertedWith("Not your turn");
        for (let j = id; j < id + 4; j++) await game.connect(seat(j)).commitVote(id, 1);
        await teller.revealLie(id, 1, secret);
        expect((await game.getTurn()).player).to.equal(seat(id).address);
      }
      expect((await game.getTurn()).player).to.equal(seat(0).address);
    });

    it("rejects reading a round that does not exist", async function () {
      const { game } = await loadFixture(deployFixture);
      await expect(game.getRound(0)).to.be.revertedWith("Round does not exist");
      await expect(game.getRound(1)).to.be.revertedWith("Round does not exist");
    });
  });

  describe("Feature 2: commitVote (cast a vote)", function () {
    it("records a vote and counts it", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      await game.startGame([teller, alice]);
      await game.connect(teller).startRound(makeHash(3, secretOf("t"), teller.address));

      await expect(game.connect(alice).commitVote(1, 1))
        .to.emit(game, "VoteCommitted")
        .withArgs(1, alice.address);

      expect((await game.getRound(1)).voteCount).to.equal(1);
      expect(await game.getPlayers()).to.deep.equal([teller.address, alice.address]);
    });

    it("rejects a round that does not exist", async function () {
      const { game, alice } = await loadFixture(deployFixture);
      await expect(game.connect(alice).commitVote(1, 1)).to.be.revertedWith("Round does not exist");
    });

    it("rejects the teller voting in their own round", async function () {
      const { game, teller } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(teller).commitVote(1, 1)).to.be.revertedWith("Teller cannot vote");
    });

    it("rejects a second vote from the same wallet", async function () {
      const { game, alice } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(alice).commitVote(1, 1)).to.be.revertedWith("Already voted");
    });

    it("rejects guesses outside 1 to 3", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      await game.startGame([teller, alice]);
      await game.startRound(secretOf("lie"));
      for (const guess of [0, 4])
        await expect(game.connect(alice).commitVote(1, guess)).to.be.revertedWith("Guess must be 1, 2 or 3");
    });

    it("rejects votes after the lie is revealed", async function () {
      const { game, teller, dave, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await game.connect(teller).revealLie(1, lie, tellerSecret);
      await expect(game.connect(dave).commitVote(1, 1)).to.be.revertedWith("Voting is closed");
    });
  });

  describe("Feature 3: revealLie", function () {
    it("closes voting, stores the lie and gives the teller +1 per player fooled", async function () {
      const { game, teller, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);

      await expect(game.connect(teller).revealLie(1, lie, tellerSecret))
        .to.emit(game, "LieRevealed")
        .withArgs(1, lie, 3);

      const round = await game.getRound(1);
      expect(round.lieRevealed).to.equal(true);
      expect(round.lie).to.equal(lie);
      expect(await game.scores(teller.address)).to.equal(1);
    });

    it("rejects anyone but the teller", async function () {
      const { game, alice, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(alice).revealLie(1, lie, tellerSecret)).to.be.revertedWith(
        "Only the teller can reveal"
      );
    });

    it("rejects a lie that is not 1, 2 or 3", async function () {
      const { game, teller, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(teller).revealLie(1, 0, tellerSecret)).to.be.revertedWith("Lie must be 1, 2 or 3");
      await expect(game.connect(teller).revealLie(1, 4, tellerSecret)).to.be.revertedWith("Lie must be 1, 2 or 3");
    });

    it("rejects a teller trying to change the lie after seeing votes", async function () {
      const { game, teller, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(teller).revealLie(1, 1, tellerSecret)).to.be.revertedWith("Lie does not match hash");
    });

    it("rejects the wrong secret", async function () {
      const { game, teller, lie } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(teller).revealLie(1, lie, secretOf("wrong"))).to.be.revertedWith(
        "Lie does not match hash"
      );
    });

    it("rejects revealing twice", async function () {
      const { game, teller, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await game.connect(teller).revealLie(1, lie, tellerSecret);
      await expect(game.connect(teller).revealLie(1, lie, tellerSecret)).to.be.revertedWith("Lie already revealed");
    });
  });

  it("scores only once and reports results without publishing guess numbers", async function () {
    const { game, teller, alice, bob, carol, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);
    const scores = () => Promise.all([teller, alice, bob, carol].map(p => game.scores(p.address)));
    await expect(game.revealLie(1, 1, tellerSecret)).to.be.revertedWith("Lie does not match hash");
    expect(await scores()).to.deep.equal([0n, 0n, 0n, 0n]);
    await expect(game.revealLie(1, lie, tellerSecret))
      .to.emit(game, "VoteScored").withArgs(1, alice.address, true)
      .and.to.emit(game, "VoteScored").withArgs(1, carol.address, false);
    await expect(game.revealLie(1, lie, tellerSecret)).to.be.revertedWith("Lie already revealed");
    expect(await scores()).to.deep.equal([1n, 1n, 1n, 0n]);
    expect(await game.getTurn()).to.deep.equal([1n, alice.address]);
  });

  it("awards all four points to a teller who fools everyone", async function () {
    const { game, teller } = await loadFixture(deployFixture);
    const seats = (await ethers.getSigners()).slice(0, 5);
    await game.startGame(seats);
    const secret = secretOf("all wrong");
    await game.startRound(makeHash(2, secret, teller.address));
    for (const voter of seats.slice(1)) await game.connect(voter).commitVote(1, 1);
    await game.revealLie(1, 2, secret);
    expect(await game.scores(teller.address)).to.equal(4);
    for (const voter of seats.slice(1)) expect(await game.scores(voter.address)).to.equal(0);
  });

  describe("Endgame", function () {
    async function playRound(game, seats, index, guess) {
      const teller = seats[index % seats.length];
      const secret = secretOf("round " + index);
      await game.connect(teller).startRound(makeHash(1, secret, teller.address));
      for (let j = 1; j < seats.length; j++) {
        const voter = seats[(index + j) % seats.length];
        await game.connect(voter).commitVote(index + 1, guess);
      }
      await game.connect(teller).revealLie(index + 1, 1, secret);
    }

    for (const size of [2, 3, 4, 5]) {
      it(`sets a ${3 * size}-point target for ${size} players`, async function () {
        const { game } = await loadFixture(deployFixture);
        await game.startGame((await ethers.getSigners()).slice(0, size));
        expect(await game.winningScore()).to.equal(3 * size);
      });
    }

    it("stops at six points for two players and blocks both round entry points", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      const seats = [teller, alice];
      await game.startGame(seats);
      for (let i = 0; i < 6; i++) {
        expect((await game.getTurn()).phase).to.equal(1);
        await playRound(game, seats, i, i % 2 ? 1 : 2);
      }
      expect(await game.getTurn()).to.deep.equal([4n, ethers.ZeroAddress]);
      expect(await game.getWinners()).to.deep.equal([[teller.address], 6n]);
      const hash = secretOf("extra");
      await expect(game.startRound(hash)).to.be.revertedWith("Game over");
      await expect(game.startRoundWithStories(hash, ["a", "b", "c"])).to.be.revertedWith("Game over");
      expect(await game.roundCount()).to.equal(6);
    });

    it("counts all points when a teller jumps from eight to ten", async function () {
      const { game, teller, alice, bob } = await loadFixture(deployFixture);
      const seats = [teller, alice, bob];
      await game.startGame(seats);
      for (let i = 0; i < 7; i++) await playRound(game, seats, i, i % 3 ? 1 : 2);
      expect((await game.getTurn()).phase).to.equal(4);
      expect(await game.getWinners()).to.deep.equal([[teller.address], 10n]);
    });

    it("shares the win when two voters reach nine in the same round", async function () {
      const { game, teller, alice, bob } = await loadFixture(deployFixture);
      const seats = [teller, alice, bob];
      await game.startGame(seats);
      for (let i = 0; i < 13; i++) await playRound(game, seats, i, 1);
      expect((await game.getTurn()).phase).to.equal(4);
      expect(await game.getWinners()).to.deep.equal([[alice.address, bob.address], 9n]);
    });
  });

  describe("Full game and winners", function () {
    it("plays two rounds and reports the top scorers, including ties", async function () {
      const { game, teller, alice, bob, carol, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);

      // Round 1: lie is 3. alice and bob guessed right, carol was fooled.
      await game.connect(teller).revealLie(1, lie, tellerSecret);
      expect(await game.scores(teller.address)).to.equal(1);
      expect(await game.scores(alice.address)).to.equal(1);
      expect(await game.scores(bob.address)).to.equal(1);
      expect(await game.scores(carol.address)).to.equal(0);

      let [winners, topScore] = await game.getWinners();
      expect(winners).to.deep.equal([teller.address, alice.address, bob.address]);
      expect(topScore).to.equal(1);

      // Round 2: alice tells, lie is 1. bob and carol both get fooled.
      const aliceSecret = secretOf("round2-alice");
      await game.connect(alice).startRound(makeHash(1, aliceSecret, alice.address));
      await game.connect(bob).commitVote(2, 2);
      await game.connect(carol).commitVote(2, 3);
      await game.connect(teller).commitVote(2, 1);
      await game.connect(alice).revealLie(2, 1, aliceSecret);

      // alice: 1 + 2 fooled = 3. She leads alone.
      [winners, topScore] = await game.getWinners();
      expect(winners).to.deep.equal([alice.address]);
      expect(topScore).to.equal(3);
      expect(await game.getPlayers()).to.deep.equal([teller.address, alice.address, bob.address, carol.address]);
    });
  });
});
