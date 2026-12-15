// Write transactions. A successful round start clears only the teller's draft.
import { state, toast, errorText, isMe, makeHash, newSecret, loadSecret, saveSecret } from './game.js'
import { render } from './view.js'
import { refresh } from './rounds.js'
import { readStories, clearDraft } from './stories.js'

// The contract, ready to send transactions from the current player.
function writer() {
  return state.contract.connect(state.signer)
}

// Send one transaction, show progress, then reload the game.
async function sendTx(what, makeTx, after) {
  if (state.busy) return null
  if (!state.signer) {
    toast('Connect MetaMask or pick a test account first.', 'err')
    return null
  }
  state.busy = true
  render()
  try {
    toast(
      state.mode === 'metamask' ? `${what}: confirm in MetaMask…` : `${what}…`,
    )
    const tx = await makeTx(writer())
    const receipt = await tx.wait()
    if (after) await after(receipt)
    toast(`${what}: done.`, 'ok')
    return receipt
  } catch (e) {
    toast(errorText(e), 'err', 7000)
    return null
  } finally {
    state.busy = false
    await refresh()
  }
}

// ---------- game actions ----------
export async function startGame() {
  const roster = [...state.roster]
  await sendTx('Starting the game', c => c.startGame(roster))
}

async function startRound() {
  const choice = state.picks['lie:0']
  if (!choice) return toast('Pick which story is the lie: 1, 2 or 3.', 'err')
  const secret = newSecret()
  const me = state.account
  const stories = readStories()
  if (!stories) return
  const hash = makeHash(choice, secret, me)
  await sendTx(
    'Locking the lie',
    (contract) => stories.length
      ? contract.startRoundWithStories(hash, stories)
      : contract.startRound(hash),
    async (receipt) => {
      const ev = receipt.logs
        .map((l) => {
          try {
            return state.iface.parseLog(l)
          } catch {
            return null
          }
        })
        .find((p) => p && p.name === 'RoundStarted')
      const roundId = Number(ev.args.roundId)
      saveSecret(roundId, 'lie', { choice, secret, tx: receipt.hash }, me)
      clearDraft(me)
      state.validTx.set(receipt.hash, true)
      if (isMe(me)) delete state.picks['lie:0']
    },
  )
}

async function commitVote(roundId) {
  const choice = state.picks[`vote:${roundId}`]
  if (!choice) return toast('Pick your guess first: 1, 2 or 3.', 'err')
  await sendTx(`Locking your guess for round ${roundId}`, c =>
    c.commitVote(roundId, choice),
    () => { delete state.picks[`vote:${roundId}`] },
  )
}

async function revealLie(roundId, manual) {
  const s = manual || loadSecret(roundId, 'lie')
  await sendTx(`Scoring round ${roundId}`, (c) =>
    c.revealLie(roundId, s.choice, s.secret),
  )
}

// For when this browser doesn't have the secret (another browser, cleared storage).
function readManual(kind, roundId) {
  const choice = state.picks[`${kind}:${roundId}`]
  const secret = (
    document.querySelector(`[data-keep="secret-${kind}-${roundId}"]`)?.value ||
    ''
  ).trim()
  if (!choice) return toast('Pick the number you locked.', 'err'), null
  if (!/^0x[0-9a-fA-F]{64}$/.test(secret))
    return toast('The secret is 0x followed by 64 hex characters.', 'err'), null
  return { choice, secret }
}


export { startRound, commitVote, revealLie, readManual }
