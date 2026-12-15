// Read the contract, match events to rounds and calculate the leaderboard.
import { state, winningScore, banner, esc, errorText, same, isMe, loadSecret, lieSecretIsValid } from './game.js'
import { render } from './view.js'

// ---------- reading the chain ----------
let refreshing = false
let again = false

async function refresh() {
  if (!state.contract) return
  if (refreshing) {
    again = true
    return
  }
  refreshing = true
  try {
    do {
      again = false
      const account = state.account
      const view = await loadView()
      if (account !== state.account || again) continue
      state.view = view
      render()
    } while (again)
  } catch (e) {
    console.error(e)
    banner(`<b>Lost contact with the node.</b> ${esc(errorText(e))}`)
  } finally {
    refreshing = false
  }
}

async function loadView() {
  const c = state.contract
  const [count, players, turn, winnersResult, logs] = await Promise.all([
    c.roundCount(),
    c.getPlayers(),
    c.getTurn(),
    c.getWinners(),
    state.read.getLogs({
      address: state.cfg.address,
      fromBlock: 0,
      toBlock: 'latest',
    }),
  ])
  banner(null)

  // Decode the event log in order.
  const events = logs
    .map((l) => {
      try {
        const p = state.iface.parseLog(l)
        return p && { name: p.name, args: p.args, block: l.blockNumber }
      } catch {
        return null
      }
    })
    .filter(Boolean)

  const rounds = []
  for (let id = Number(count); id >= 1; id--) {
    const r = await c.getRound(id)
    const round = {
      id,
      teller: r.teller,
      lieRevealed: r.lieRevealed,
      lie: Number(r.lie),
      voteCount: Number(r.voteCount),
      voters: [],
      lieSecret: null,
    }
    if (isMe(round.teller) && !round.lieRevealed) {
      const saved = loadSecret(id, 'lie')
      if (await lieSecretIsValid(saved)) round.lieSecret = saved
    }
    rounds.push(round)
  }

  // Who voted in each round, and how they scored (from the events).
  const byId = new Map(rounds.map((r) => [r.id, r]))
  for (const e of events) {
    const r = byId.get(Number(e.args.roundId))
    if (!r) continue
    if (e.name === 'StoriesPublished') r.stories = Array.from(e.args.stories)
    if (e.name === 'VoteCommitted')
      r.voters.push({ addr: e.args.voter, correct: null })
    if (e.name === 'VoteScored') {
      const v = r.voters.find((x) => same(x.addr, e.args.voter))
      if (v) v.correct = e.args.correct
    }
  }

  const scores = await Promise.all(players.map((p) => c.scores(p)))
  const winners = winnersResult.winners.map((w) => w.toLowerCase())
  const board = players
    .map((p, i) => ({
      addr: p,
      score: Number(scores[i]),
      winner: winners.includes(p.toLowerCase()),
    }))
    .sort((a, b) => b.score - a.score || a.addr.localeCompare(b.addr))

  const target = winningScore(players.length)
  const topScore = Number(winnersResult.topScore)
  // Games already deployed before the Finished phase still return Tell at the target.
  const phase = target > 0 && topScore >= target
    ? 'finished'
    : ['setup', 'tell', 'guess', 'lie', 'finished'][Number(turn.phase)]
  return { players, phase, current: turn.player, rounds, events, board, topScore, target }
}

export { refresh }
