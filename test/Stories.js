const { expect } = require("chai")
const { ethers } = require("hardhat")

describe("Written stories", function () {
  const stories = ["I sing.", "I dance.", "I fly."]
  const secret = ethers.id("demo")
  let game, teller, voter, hash

  beforeEach(async function () {
    const accounts = await ethers.getSigners()
    teller = accounts[0]
    voter = accounts[1]
    game = await ethers.deployContract("BroTrustMe")
    await game.startGame([teller, voter])
    hash = await game.computeHash(3, secret, teller.address)
  })

  it("publishes exactly three stories without revealing the lie", async function () {
    await expect(game.startRoundWithStories(hash, stories))
      .to.emit(game, "StoriesPublished").withArgs(1, stories)
    expect((await game.getRound(1)).lie).to.equal(0)
  })

  it("rejects a missing story without opening a round", async function () {
    await expect(game.startRoundWithStories(hash, ["A", "", "C"])).to.be.revertedWith("Invalid story length")
    expect(await game.roundCount()).to.equal(0)
  })

  it("checks UTF-8 bytes at the limit", async function () {
    await game.startRoundWithStories(hash, ["A", "B", "é".repeat(256)])
    await expect(game.startRoundWithStories(hash, ["A", "B", "é".repeat(257)])).to.be.revertedWith("Invalid story length")
  })

  it("keeps edits in a new round and scores the original vote", async function () {
    await game.startRoundWithStories(hash, stories)
    await game.connect(voter).commitVote(1, 3)
    const revised = ["I sing.", "I dance.", "I swim."]
    await game.revealLie(1, 3, secret)
    await game.connect(voter).startRoundWithStories(await game.computeHash(2, ethers.id("next"), voter.address), revised)
    const events = await game.queryFilter(game.filters.StoriesPublished())
    expect(events[0].args.stories).to.deep.equal(stories)
    expect(events[1].args.stories).to.deep.equal(revised)
    expect(await game.scores(voter.address)).to.equal(1)
    expect((await game.getRound(2)).lieRevealed).to.equal(false)
  })
})
