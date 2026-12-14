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

  // A round where the lie is #3 and alice, bob and carol have voted.
  // alice and bob guess 3 (correct), carol guesses 1 (fooled).
  async function roundWithVotesFixture() {
    const f = await deployFixture();
    const { game, teller, alice, bob, carol } = f;

    const lie = 3;
    const tellerSecret = secretOf("teller-secret");
    await game.connect(teller).startRound(makeHash(lie, tellerSecret, teller.address));

    const guesses = {
      alice: { signer: alice, guess: 3, secret: secretOf("alice-secret") },
      bob: { signer: bob, guess: 3, secret: secretOf("bob-secret") },
      carol: { signer: carol, guess: 1, secret: secretOf("carol-secret") },
    };
    for (const v of Object.values(guesses)) {
      await game.connect(v.signer).commitVote(1, makeHash(v.guess, v.secret, v.signer.address));
    }

    return { ...f, lie, tellerSecret, guesses };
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
      expect(await game.getPlayers()).to.deep.equal([teller.address]);
    });

    it("rejects an empty hash", async function () {
      const { game } = await loadFixture(deployFixture);
      await expect(game.startRound(ethers.ZeroHash)).to.be.revertedWith("Lie hash is empty");
    });

    it("lets several rounds be open at once", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      await game.connect(teller).startRound(makeHash(1, secretOf("a"), teller.address));
      await game.connect(alice).startRound(makeHash(2, secretOf("b"), alice.address));
      expect(await game.roundCount()).to.equal(2);
      expect((await game.getRound(2)).teller).to.equal(alice.address);
    });

    it("rejects reading a round that does not exist", async function () {
      const { game } = await loadFixture(deployFixture);
      await expect(game.getRound(0)).to.be.revertedWith("Round does not exist");
      await expect(game.getRound(1)).to.be.revertedWith("Round does not exist");
    });
  });

  describe("Feature 2: commitVote (cast a hidden vote)", function () {
    it("records a hidden vote and counts it", async function () {
      const { game, teller, alice } = await loadFixture(deployFixture);
      await game.connect(teller).startRound(makeHash(3, secretOf("t"), teller.address));
      const voteHash = makeHash(1, secretOf("a"), alice.address);

      await expect(game.connect(alice).commitVote(1, voteHash))
        .to.emit(game, "VoteCommitted")
        .withArgs(1, alice.address);

      const vote = await game.votes(1, alice.address);
      expect(vote.voteHash).to.equal(voteHash);
      expect(vote.revealed).to.equal(false);
      expect((await game.getRound(1)).voteCount).to.equal(1);
      expect(await game.getPlayers()).to.deep.equal([teller.address, alice.address]);
    });

    it("rejects a round that does not exist", async function () {
      const { game, alice } = await loadFixture(deployFixture);
      await expect(game.connect(alice).commitVote(1, secretOf("h"))).to.be.revertedWith("Round does not exist");
    });

    it("rejects the teller voting in their own round", async function () {
      const { game, teller } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(teller).commitVote(1, secretOf("h"))).to.be.revertedWith("Teller cannot vote");
    });

    it("rejects a second vote from the same wallet", async function () {
      const { game, alice } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(alice).commitVote(1, secretOf("h"))).to.be.revertedWith("Already voted");
    });

    it("rejects an empty vote hash", async function () {
      const { game, dave } = await loadFixture(roundWithVotesFixture);
      await expect(game.connect(dave).commitVote(1, ethers.ZeroHash)).to.be.revertedWith("Vote hash is empty");
    });

    it("rejects votes after the lie is revealed", async function () {
      const { game, teller, dave, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);
      await game.connect(teller).revealLie(1, lie, tellerSecret);
      await expect(game.connect(dave).commitVote(1, secretOf("h"))).to.be.revertedWith("Voting is closed");
    });
  });

  describe("Feature 3a: revealLie", function () {
    it("closes voting, stores the lie and gives the teller +1 per vote", async function () {
      const { game, teller, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);

      await expect(game.connect(teller).revealLie(1, lie, tellerSecret))
        .to.emit(game, "LieRevealed")
        .withArgs(1, lie, 3);

      const round = await game.getRound(1);
      expect(round.lieRevealed).to.equal(true);
      expect(round.lie).to.equal(lie);
      expect(await game.scores(teller.address)).to.equal(3);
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

  describe("Feature 3b: revealVote", function () {
    it("rejects revealing before the lie is revealed", async function () {
      const { game, guesses } = await loadFixture(roundWithVotesFixture);
      const a = guesses.alice;
      await expect(game.connect(a.signer).revealVote(1, a.guess, a.secret)).to.be.revertedWith("Lie not revealed yet");
    });

    describe("after the lie is revealed", function () {
      async function revealedFixture() {
        const f = await roundWithVotesFixture();
        await f.game.connect(f.teller).revealLie(1, f.lie, f.tellerSecret);
        return f;
      }

      it("correct guess: voter +1, teller -1", async function () {
        const { game, teller, guesses } = await loadFixture(revealedFixture);
        const a = guesses.alice;

        await expect(game.connect(a.signer).revealVote(1, a.guess, a.secret))
          .to.emit(game, "VoteRevealed")
          .withArgs(1, a.signer.address, a.guess, true);

        expect(await game.scores(a.signer.address)).to.equal(1);
        expect(await game.scores(teller.address)).to.equal(2);
        const vote = await game.votes(1, a.signer.address);
        expect(vote.revealed).to.equal(true);
        expect(vote.guess).to.equal(a.guess);
      });

      it("wrong guess: can be revealed but changes no score", async function () {
        const { game, teller, guesses } = await loadFixture(revealedFixture);
        const c = guesses.carol;

        await expect(game.connect(c.signer).revealVote(1, c.guess, c.secret))
          .to.emit(game, "VoteRevealed")
          .withArgs(1, c.signer.address, c.guess, false);

        expect(await game.scores(c.signer.address)).to.equal(0);
        expect(await game.scores(teller.address)).to.equal(3);
      });

      it("rejects a wallet that did not vote", async function () {
        const { game, dave } = await loadFixture(revealedFixture);
        await expect(game.connect(dave).revealVote(1, 3, secretOf("d"))).to.be.revertedWith("You did not vote");
      });

      it("rejects a guess that is not 1, 2 or 3", async function () {
        const { game, guesses } = await loadFixture(revealedFixture);
        const a = guesses.alice;
        await expect(game.connect(a.signer).revealVote(1, 4, a.secret)).to.be.revertedWith("Guess must be 1, 2 or 3");
      });

      it("rejects a voter switching to the right answer after seeing the lie", async function () {
        const { game, guesses } = await loadFixture(revealedFixture);
        const c = guesses.carol; // carol voted 1, the lie is 3
        await expect(game.connect(c.signer).revealVote(1, 3, c.secret)).to.be.revertedWith(
          "Guess does not match hash"
        );
      });

      it("rejects revealing twice", async function () {
        const { game, guesses } = await loadFixture(revealedFixture);
        const a = guesses.alice;
        await game.connect(a.signer).revealVote(1, a.guess, a.secret);
        await expect(game.connect(a.signer).revealVote(1, a.guess, a.secret)).to.be.revertedWith(
          "Vote already revealed"
        );
      });
    });
  });

  describe("Security: copying someone else's hidden vote", function () {
    it("a copied vote hash can never be revealed by the copier", async function () {
      const { game, teller, alice, dave } = await loadFixture(deployFixture);
      const lie = 2;
      const tellerSecret = secretOf("t");
      await game.connect(teller).startRound(makeHash(lie, tellerSecret, teller.address));

      // alice votes correctly; dave copies alice's hash straight from the chain
      const aliceSecret = secretOf("alice");
      const aliceHash = makeHash(2, aliceSecret, alice.address);
      await game.connect(alice).commitVote(1, aliceHash);
      await game.connect(dave).commitVote(1, aliceHash);

      await game.connect(teller).revealLie(1, lie, tellerSecret);
      await game.connect(alice).revealVote(1, 2, aliceSecret);

      // dave now knows alice's guess and secret, but the hash includes alice's address
      await expect(game.connect(dave).revealVote(1, 2, aliceSecret)).to.be.revertedWith("Guess does not match hash");
      expect(await game.scores(dave.address)).to.equal(0);
    });
  });

  describe("Full game and winners", function () {
    it("plays two rounds and reports the top scorers, including ties", async function () {
      const { game, teller, alice, bob, carol, guesses, lie, tellerSecret } = await loadFixture(roundWithVotesFixture);

      // Round 1: lie is 3. alice and bob guessed right, carol was fooled.
      await game.connect(teller).revealLie(1, lie, tellerSecret);
      for (const v of Object.values(guesses)) {
        await game.connect(v.signer).revealVote(1, v.guess, v.secret);
      }
      // teller: +3 then -2 = 1 (fooled carol); alice 1; bob 1; carol 0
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
      await game.connect(bob).commitVote(2, makeHash(2, secretOf("b2"), bob.address));
      await game.connect(carol).commitVote(2, makeHash(3, secretOf("c2"), carol.address));
      await game.connect(alice).revealLie(2, 1, aliceSecret);

      // alice: 1 + 2 fooled = 3. She wins alone.
      [winners, topScore] = await game.getWinners();
      expect(winners).to.deep.equal([alice.address]);
      expect(topScore).to.equal(3);
      expect(await game.getPlayers()).to.deep.equal([teller.address, alice.address, bob.address, carol.address]);
    });
  });
});
