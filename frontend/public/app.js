// Entry point. Connect a wallet, load the first snapshot and route player actions.
import { $, state, ethers, CHAIN_ID, CHAIN_HEX, esc, short, label, banner, toast, errorText } from './game.js'
import { render, renderWallet } from './view.js'
import { refresh } from './rounds.js'
import { startGame, startRound, commitVote, revealLie, readManual } from './actions.js'
import { editCopy, saveDraft } from './stories.js'

$('#start-card').addEventListener('input', saveDraft)

// ---------- startup ----------
async function init() {
  let cfg
  try {
    const res = await fetch('/config.json', { cache: 'no-store' })
    cfg = await res.json()
    if (cfg.error) throw new Error(cfg.error)
  } catch (e) {
    banner(`<b>Can't load the game.</b> ${esc(e.message)}`)
    return
  }
  state.cfg = cfg
  state.iface = new ethers.Interface(cfg.abi)

  const net = ethers.Network.from(CHAIN_ID)
  state.read = new ethers.JsonRpcProvider(`${location.origin}/rpc`, net, {
    staticNetwork: net,
  })
  state.read.pollingInterval = 1000
  state.contract = new ethers.Contract(cfg.address, cfg.abi, state.read)

  try {
    state.nodeAccounts = (await state.read.send('eth_accounts', [])).map((a) =>
      a.toLowerCase(),
    )
  } catch (e) {
    banner(
      `<b>The Hardhat node isn't running.</b> Start it with <code>npx hardhat node</code>, deploy with <code>npm run deploy</code>, then reload.`,
    )
    return
  }

  const code = await state.read.getCode(cfg.address)
  if (code === '0x') {
    banner(
      `<b>No contract at ${esc(
        short(cfg.address),
      )} on this node.</b> The node was probably restarted. Run <code>npm run deploy</code>, then reload.`,
    )
    return
  }

  $('#foot').innerHTML = `Contract <code>${esc(
    cfg.address,
  )}</code> · Hardhat local (chain ${CHAIN_ID}) · Test accounts only. Never use a real wallet or seed phrase here.`

  renderWallet()
  await refresh()
  state.read.on('block', () => refresh())

  if (window.ethereum) {
    window.ethereum.on?.('accountsChanged', (accs) => {
      if (state.mode !== 'metamask') return
      if (!accs.length) return disconnect()
      connectMetaMask()
    })
    window.ethereum.on?.('chainChanged', () => location.reload())
  }
}

// ---------- wallets ----------
async function connectMetaMask() {
  if (!window.ethereum) {
    toast(
      "MetaMask isn't installed in this browser. Use a test account instead, or install MetaMask.",
      'err',
      7000,
    )
    return
  }
  try {
    const provider = new ethers.BrowserProvider(window.ethereum)
    await provider.send('eth_requestAccounts', [])
    await switchToHardhat()
    const signer = await provider.getSigner()
    state.signer = signer
    state.account = await signer.getAddress()
    state.mode = 'metamask'
    state.picks = {}
    toast(`Connected ${label(state.account)} through MetaMask.`, 'ok')
  } catch (e) {
    toast(errorText(e), 'err', 7000)
  }
  renderWallet()
  refresh()
}

// Ask MetaMask to use the Hardhat network (adding it the first time).
async function switchToHardhat() {
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: CHAIN_HEX }],
    })
  } catch (e) {
    if (e.code !== 4902) throw e
    await window.ethereum.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: CHAIN_HEX,
          chainName: 'Hardhat Local',
          rpcUrls: ['http://127.0.0.1:8545'],
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        },
      ],
    })
  }
}

async function useLocalAccount(address) {
  if (!address) return disconnect()
  state.signer = await state.read.getSigner(address)
  state.account = ethers.getAddress(address)
  state.mode = 'local'
  state.picks = {}
  toast(`Playing as ${label(state.account)} (test account).`, 'ok')
  renderWallet()
  await refresh()
}

function disconnect() {
  state.picks = {}
  state.signer = null
  state.account = null
  state.mode = null
  renderWallet()
  refresh()
}

async function begin() {
  const first = state.roster[0]
  if (state.roster.length < 2 || state.roster.length > 5) return
  if (state.mode !== 'metamask') {
    state.busy = true
    render()
    try {
      await useLocalAccount(first)
    } catch (e) {
      toast(errorText(e), 'err')
      return
    } finally {
      state.busy = false
      render()
    }
  }
  await startGame()
}

// ---------- clicks ----------
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-action]')
  if (state.busy || !btn || btn.tagName === 'SELECT') return
  const id = Number(btn.dataset.round)
  switch (btn.dataset.action) {
    case 'select-player': {
      const address = btn.dataset.address
      const i = state.roster.indexOf(address)
      if (i >= 0) state.roster.splice(i, 1)
      else if (state.roster.length < 5) state.roster.push(address)
      return render()
    }
    case 'begin':
      return begin()
    case 'take-turn':
      return useLocalAccount(state.view.current)
    case 'edit-copy':
      return editCopy(id)
    case 'connect':
      return connectMetaMask()
    case 'pick':
      state.picks[`${btn.dataset.kind}:${btn.dataset.round}`] = Number(
        btn.dataset.choice,
      )
      return render()
    case 'start':
      return startRound()
    case 'vote':
      return commitVote(id)
    case 'reveal-lie':
      return revealLie(id)
    case 'manual-reveal-lie': {
      const m = readManual('lie', id)
      return m && revealLie(id, m)
    }
  }
})

document.addEventListener('change', (ev) => {
  if (ev.target.dataset.action === 'local' && !state.busy) useLocalAccount(ev.target.value)
})

init()
