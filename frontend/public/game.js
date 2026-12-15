/* Bro, Trust Me: game page
 *
 * Reads:  straight from the local Hardhat node, through /rpc on our server.
 * Writes: signed by MetaMask, or by one of the node's test accounts when
 *         "play as test account" is picked (handy for several players on one laptop).
 *
 * Commit-reveal in the browser:
 *   1. pick a number, make a random 32-byte secret
 *   2. send hash(number, secret, my address) to the contract (same formula as computeHash)
 *   3. keep number + secret in this browser (localStorage) until it's time to reveal
 */
'use strict'

const { ethers } = window
// Also used before the lineup has been submitted to the contract.
export const winningScore = playerCount => 3 * playerCount
const CHAIN_ID = 31337
const CHAIN_HEX = '0x7a69'

const state = {
  cfg: null, // { address, abi, chainId } from /config.json
  read: null, // provider for reads (local node)
  contract: null, // read-only contract
  iface: null, // ABI decoder for events
  signer: null, // who sends transactions
  account: null, // current player's address
  mode: null, // "metamask" | "local"
  nodeAccounts: [], // the node's 20 test accounts, lowercased, for display names
  view: null, // last data loaded from the chain
  picks: {}, // selected 1/2/3 per form, e.g. { "lie:0": 3, "vote:2": 1 }
  roster: [],
  busy: false,
  validTx: new Map(), // tx hash -> was it mined by me on this node? (spots a restarted node)
}

// ---------- small helpers ----------
const $ = (sel) => document.querySelector(sel)
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const isMe = (addr) => same(addr, state.account)
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[
        c
      ]),
  )

const names = [
  'Rafael', 'Mika', 'Enzo', 'Clara', 'Jasper',
  'Lia', 'Gabriel', 'Nina', 'Theo', 'Isabel',
  'Marco', 'Sofia', 'Lucas', 'Jasmine', 'Adrian',
  'Camille', 'Miguel', 'Bianca', 'Noel', 'Andrea',
]

function label(addr) {
  const i = state.nodeAccounts.indexOf(addr.toLowerCase())
  return names[i] ?? short(addr)
}

function who(addr) {
  return isMe(addr) ? `<b>${esc(label(addr))} (you)</b>` : esc(label(addr))
}

// The same hash the contract checks: keccak256(abi.encodePacked(uint8 choice, bytes32 secret, address player))
const makeHash = (choice, secret, addr) =>
  ethers.solidityPackedKeccak256(
    ['uint8', 'bytes32', 'address'],
    [choice, secret, addr],
  )
const newSecret = () => ethers.hexlify(ethers.randomBytes(32))

// ---------- secrets kept in this browser ----------
function secretKey(roundId, kind, account = state.account) {
  return `btm:${
    state.cfg.address
  }:${account.toLowerCase()}:${roundId}:${kind}`
}
function saveSecret(roundId, kind, data, account) {
  localStorage.setItem(secretKey(roundId, kind, account), JSON.stringify(data))
}
function loadSecret(roundId, kind) {
  try {
    return JSON.parse(localStorage.getItem(secretKey(roundId, kind)))
  } catch {
    return null
  }
}

// A saved lie only counts if its startRound transaction exists on this node and was sent by me.
// After the node restarts, old saved secrets fail this check and are ignored.
async function lieSecretIsValid(saved) {
  if (!saved || !saved.tx) return false
  if (!state.validTx.has(saved.tx)) {
    const receipt = await state.read
      .getTransactionReceipt(saved.tx)
      .catch(() => null)
    state.validTx.set(saved.tx, !!receipt && same(receipt.from, state.account))
  }
  return state.validTx.get(saved.tx)
}

// ---------- messages ----------
function toast(text, kind = 'info', ms = 4500) {
  const el = document.createElement('div')
  el.className = `toast ${kind}`
  el.textContent = text
  $('#toasts').appendChild(el)
  setTimeout(() => el.remove(), ms)
}

function banner(html) {
  const b = $('#banner')
  b.hidden = !html
  b.innerHTML = html || ''
}

// Turn wallet / node errors into the contract's own require() message when there is one.
function errorText(e) {
  if (e?.code === 'ACTION_REJECTED' || e?.info?.error?.code === 4001)
    return 'Cancelled in the wallet.'
  const raw =
    e?.reason ||
    e?.info?.error?.data?.message ||
    e?.info?.error?.message ||
    e?.error?.message ||
    e?.shortMessage ||
    e?.message ||
    String(e)
  const m =
    raw.match(/reverted with reason string '([^']+)'/) ||
    raw.match(/execution reverted:?\s*"?([^"]+?)"?$/)
  return m ? m[1] : raw
}


export { ethers, CHAIN_ID, CHAIN_HEX, state, $, short, same, isMe, esc, label, who,
  makeHash, newSecret, saveSecret, loadSecret, lieSecretIsValid, toast, banner, errorText }
