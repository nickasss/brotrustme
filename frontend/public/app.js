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
"use strict";

const { ethers } = window;
const CHAIN_ID = 31337;
const CHAIN_HEX = "0x7a69";

const state = {
  cfg: null,          // { address, abi, chainId } from /config.json
  read: null,         // provider for reads (local node)
  contract: null,     // read-only contract
  iface: null,        // ABI decoder for events
  signer: null,       // who sends transactions
  account: null,      // current player's address
  mode: null,         // "metamask" | "local"
  nodeAccounts: [],   // the node's 20 test accounts, lowercased, for "Acct #n" labels
  view: null,         // last data loaded from the chain
  picks: {},          // selected 1/2/3 per form, e.g. { "lie:0": 3, "vote:2": 1 }
  busy: false,
  validTx: new Map(), // tx hash -> was it mined by me on this node? (spots a restarted node)
};

// ---------- small helpers ----------
const $ = (sel) => document.querySelector(sel);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const isMe = (addr) => same(addr, state.account);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function label(addr) {
  const i = state.nodeAccounts.indexOf(addr.toLowerCase());
  return i >= 0 ? `Acct #${i}` : short(addr);
}

function who(addr) {
  return isMe(addr) ? `<b>${esc(label(addr))} (you)</b>` : esc(label(addr));
}

// The same hash the contract checks: keccak256(abi.encodePacked(uint8 choice, bytes32 secret, address player))
const makeHash = (choice, secret, addr) =>
  ethers.solidityPackedKeccak256(["uint8", "bytes32", "address"], [choice, secret, addr]);
const newSecret = () => ethers.hexlify(ethers.randomBytes(32));

// ---------- secrets kept in this browser ----------
function secretKey(roundId, kind) {
  return `btm:${state.cfg.address}:${state.account.toLowerCase()}:${roundId}:${kind}`;
}
function saveSecret(roundId, kind, data) {
  localStorage.setItem(secretKey(roundId, kind), JSON.stringify(data));
}
function loadSecret(roundId, kind) {
  try {
    return JSON.parse(localStorage.getItem(secretKey(roundId, kind)));
  } catch {
    return null;
  }
}

// A saved lie only counts if its startRound transaction exists on this node and was sent by me.
// After the node restarts, old saved secrets fail this check and are ignored.
async function lieSecretIsValid(saved) {
  if (!saved || !saved.tx) return false;
  if (!state.validTx.has(saved.tx)) {
    const receipt = await state.read.getTransactionReceipt(saved.tx).catch(() => null);
    state.validTx.set(saved.tx, !!receipt && same(receipt.from, state.account));
  }
  return state.validTx.get(saved.tx);
}

// ---------- messages ----------
function toast(text, kind = "info", ms = 4500) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = text;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), ms);
}

function banner(html) {
  const b = $("#banner");
  b.hidden = !html;
  b.innerHTML = html || "";
}

// Turn wallet / node errors into the contract's own require() message when there is one.
function errorText(e) {
  if (e?.code === "ACTION_REJECTED" || e?.info?.error?.code === 4001) return "Cancelled in the wallet.";
  const raw =
    e?.reason ||
    e?.info?.error?.data?.message ||
    e?.info?.error?.message ||
    e?.error?.message ||
    e?.shortMessage ||
    e?.message ||
    String(e);
  const m =
    raw.match(/reverted with reason string '([^']+)'/) ||
    raw.match(/execution reverted:?\s*"?([^"]+?)"?$/);
  return m ? m[1] : raw;
}

// ---------- startup ----------
async function init() {
  let cfg;
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    cfg = await res.json();
    if (cfg.error) throw new Error(cfg.error);
  } catch (e) {
    banner(`<b>Can't load the game.</b> ${esc(e.message)}`);
    return;
  }
  state.cfg = cfg;
  state.iface = new ethers.Interface(cfg.abi);

  const net = ethers.Network.from(CHAIN_ID);
  state.read = new ethers.JsonRpcProvider(`${location.origin}/rpc`, net, { staticNetwork: net });
  state.read.pollingInterval = 1000;
  state.contract = new ethers.Contract(cfg.address, cfg.abi, state.read);

  try {
    state.nodeAccounts = (await state.read.send("eth_accounts", [])).map((a) => a.toLowerCase());
  } catch (e) {
    banner(`<b>The Hardhat node isn't running.</b> Start it with <code>npx hardhat node</code>, deploy with <code>npm run deploy</code>, then reload.`);
    return;
  }

  const code = await state.read.getCode(cfg.address);
  if (code === "0x") {
    banner(
      `<b>No contract at ${esc(short(cfg.address))} on this node.</b> The node was probably restarted. Run <code>npm run deploy</code>, then reload.`
    );
    return;
  }

  $("#foot").innerHTML = `Contract <code>${esc(cfg.address)}</code> · Hardhat local (chain ${CHAIN_ID}) · Test accounts only. Never use a real wallet or seed phrase here.`;

  renderWallet();
  await refresh();
  state.read.on("block", () => refresh());

  if (window.ethereum) {
    window.ethereum.on?.("accountsChanged", (accs) => {
      if (state.mode !== "metamask") return;
      if (!accs.length) return disconnect();
      connectMetaMask();
    });
    window.ethereum.on?.("chainChanged", () => location.reload());
  }
}

// ---------- wallets ----------
async function connectMetaMask() {
  if (!window.ethereum) {
    toast("MetaMask isn't installed in this browser. Use a test account instead, or install MetaMask.", "err", 7000);
    return;
  }
  try {
    const provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    await switchToHardhat();
    const signer = await provider.getSigner();
    state.signer = signer;
    state.account = await signer.getAddress();
    state.mode = "metamask";
    state.picks = {};
    toast(`Connected ${label(state.account)} through MetaMask.`, "ok");
  } catch (e) {
    toast(errorText(e), "err", 7000);
  }
  renderWallet();
  refresh();
}

// Ask MetaMask to use the Hardhat network (adding it the first time).
async function switchToHardhat() {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch (e) {
    if (e.code !== 4902) throw e;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: CHAIN_HEX,
          chainName: "Hardhat Local",
          rpcUrls: ["http://127.0.0.1:8545"],
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        },
      ],
    });
  }
}

async function useLocalAccount(address) {
  if (!address) return disconnect();
  state.signer = await state.read.getSigner(address);
  state.account = ethers.getAddress(address);
  state.mode = "local";
  state.picks = {};
  toast(`Playing as ${label(state.account)} (test account).`, "ok");
  renderWallet();
  refresh();
}

function disconnect() {
  state.picks = {};
  state.signer = null;
  state.account = null;
  state.mode = null;
  renderWallet();
  refresh();
}

// The contract, ready to send transactions from the current player.
function writer() {
  return state.contract.connect(state.signer);
}

// Send one transaction, show progress, then reload the game.
async function sendTx(what, makeTx, after) {
  if (state.busy) return null;
  if (!state.signer) {
    toast("Connect MetaMask or pick a test account first.", "err");
    return null;
  }
  state.busy = true;
  render();
  try {
    toast(state.mode === "metamask" ? `${what}: confirm in MetaMask…` : `${what}…`);
    const tx = await makeTx(writer());
    const receipt = await tx.wait();
    if (after) await after(receipt);
    toast(`${what}: done.`, "ok");
    return receipt;
  } catch (e) {
    toast(errorText(e), "err", 7000);
    return null;
  } finally {
    state.busy = false;
    await refresh();
  }
}

// ---------- game actions ----------
async function startRound() {
  const choice = state.picks["lie:0"];
  if (!choice) return toast("Pick which story is the lie: 1, 2 or 3.", "err");
  const secret = newSecret();
  const me = state.account;
  await sendTx(
    "Locking the lie",
    (c) => c.startRound(makeHash(choice, secret, me)),
    async (receipt) => {
      const ev = receipt.logs
        .map((l) => { try { return state.iface.parseLog(l); } catch { return null; } })
        .find((p) => p && p.name === "RoundStarted");
      const roundId = Number(ev.args.roundId);
      saveSecret(roundId, "lie", { choice, secret, tx: receipt.hash });
      state.validTx.set(receipt.hash, true);
      delete state.picks["lie:0"];
    }
  );
}

async function commitVote(roundId) {
  const choice = state.picks[`vote:${roundId}`];
  if (!choice) return toast("Pick your guess first: 1, 2 or 3.", "err");
  const secret = newSecret();
  // Saved before sending: if the transaction fails, the hash won't match the chain and it's ignored.
  saveSecret(roundId, "vote", { choice, secret });
  await sendTx(`Locking your guess for round #${roundId}`, (c) =>
    c.commitVote(roundId, makeHash(choice, secret, state.account))
  );
}

async function revealLie(roundId, manual) {
  const s = manual || loadSecret(roundId, "lie");
  await sendTx(`Revealing the lie for round #${roundId}`, (c) => c.revealLie(roundId, s.choice, s.secret));
}

async function revealVote(roundId, manual) {
  const s = manual || loadSecret(roundId, "vote");
  await sendTx(`Revealing your guess for round #${roundId}`, (c) => c.revealVote(roundId, s.choice, s.secret));
}

// For when this browser doesn't have the secret (another browser, cleared storage).
function readManual(kind, roundId) {
  const choice = state.picks[`${kind}:${roundId}`];
  const secret = (document.querySelector(`[data-keep="secret-${kind}-${roundId}"]`)?.value || "").trim();
  if (!choice) return toast("Pick the number you locked.", "err"), null;
  if (!/^0x[0-9a-fA-F]{64}$/.test(secret)) return toast("The secret is 0x followed by 64 hex characters.", "err"), null;
  return { choice, secret };
}

// ---------- reading the chain ----------
let refreshing = false;
let again = false;

async function refresh() {
  if (!state.contract) return;
  if (refreshing) { again = true; return; }
  refreshing = true;
  try {
    do {
      again = false;
      state.view = await loadView();
      render();
    } while (again);
  } catch (e) {
    console.error(e);
    banner(`<b>Lost contact with the node.</b> ${esc(errorText(e))}`);
  } finally {
    refreshing = false;
  }
}

async function loadView() {
  const c = state.contract;
  const [count, players, winnersResult, logs] = await Promise.all([
    c.roundCount(),
    c.getPlayers(),
    c.getWinners(),
    state.read.getLogs({ address: state.cfg.address, fromBlock: 0, toBlock: "latest" }),
  ]);
  banner(null);

  // All four events, oldest first.
  const events = logs
    .map((l) => {
      try {
        const p = state.iface.parseLog(l);
        return p && { name: p.name, args: p.args, block: l.blockNumber };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const rounds = [];
  for (let id = Number(count); id >= 1; id--) {
    const r = await c.getRound(id);
    const round = {
      id,
      teller: r.teller,
      lieRevealed: r.lieRevealed,
      lie: Number(r.lie),
      voteCount: Number(r.voteCount),
      voters: [],
      myVote: null,
      lieSecret: null,
      voteSecret: null,
    };
    if (state.account) {
      const v = await c.votes(id, state.account);
      round.myVote = { hash: v.voteHash, voted: v.voteHash !== ethers.ZeroHash, revealed: v.revealed, guess: Number(v.guess) };
      if (isMe(round.teller) && !round.lieRevealed) {
        const saved = loadSecret(id, "lie");
        if (await lieSecretIsValid(saved)) round.lieSecret = saved;
      }
      if (round.myVote.voted) {
        const saved = loadSecret(id, "vote");
        if (saved && makeHash(saved.choice, saved.secret, state.account) === round.myVote.hash) round.voteSecret = saved;
      }
    }
    rounds.push(round);
  }

  // Who voted in each round, and how their reveal went (from the events).
  const byId = new Map(rounds.map((r) => [r.id, r]));
  for (const e of events) {
    const r = byId.get(Number(e.args.roundId));
    if (!r) continue;
    if (e.name === "VoteCommitted") r.voters.push({ addr: e.args.voter, revealed: false });
    if (e.name === "VoteRevealed") {
      const v = r.voters.find((x) => same(x.addr, e.args.voter));
      if (v) Object.assign(v, { revealed: true, guess: Number(e.args.guess), correct: e.args.correct });
    }
  }

  const scores = await Promise.all(players.map((p) => c.scores(p)));
  const winners = winnersResult.winners.map((w) => w.toLowerCase());
  const board = players
    .map((p, i) => ({ addr: p, score: Number(scores[i]), winner: winners.includes(p.toLowerCase()) }))
    .sort((a, b) => b.score - a.score || a.addr.localeCompare(b.addr));

  return { rounds, events, board, topScore: Number(winnersResult.topScore) };
}

// ---------- drawing the page ----------
function picker(kind, roundId) {
  const chosen = state.picks[`${kind}:${roundId}`];
  return `<div class="picker" role="group">
    ${[1, 2, 3]
      .map(
        (n) => `<button type="button" class="pick ${chosen === n ? "on" : ""}" data-action="pick" data-kind="${kind}" data-round="${roundId}" data-choice="${n}" aria-pressed="${chosen === n}" aria-label="Story ${n}">
          <small>Story</small>${n}</button>`
      )
      .join("")}
  </div>`;
}

function secretBackup(saved) {
  if (!saved) return "";
  return `<details class="backup"><summary>Backup of your secret</summary>
    <p>Only needed to reveal from another browser. Number <b>#${saved.choice}</b>, secret:</p>
    <code>${esc(saved.secret)}</code></details>`;
}

function manualForm(kind, roundId, why) {
  return `<div class="manual">
    <p class="muted">${why}</p>
    ${picker(kind, roundId)}
    <input type="text" spellcheck="false" placeholder="Secret: 0x…" data-keep="secret-${kind}-${roundId}">
    <button class="btn primary" data-action="manual-${kind === "lie" ? "reveal-lie" : "reveal-vote"}" data-round="${roundId}" ${state.busy ? "disabled" : ""}>Reveal</button>
  </div>`;
}

function roundActions(r) {
  const off = state.busy ? "disabled" : "";
  if (!state.account) return `<p class="muted">Connect a wallet to play this round.</p>`;

  if (isMe(r.teller)) {
    if (!r.lieRevealed) {
      if (!r.lieSecret) {
        return manualForm("lie", r.id, "This browser doesn't have the secret for your lie. Enter the number and secret to reveal.");
      }
      return `<p>You locked <b>story #${r.lieSecret.choice}</b> as the lie. Reveal it once everyone has guessed. Revealing closes voting.</p>
        <button class="btn primary" data-action="reveal-lie" data-round="${r.id}" ${off}>Reveal the lie (#${r.lieSecret.choice})</button>
        ${secretBackup(r.lieSecret)}`;
    }
    const right = r.voters.filter((v) => v.revealed && v.correct).length;
    return `<p class="muted">You told this round. ${right} of ${r.voteCount} guessed right so far. You get +1 for each friend you fooled.</p>`;
  }

  const mv = r.myVote;
  if (!mv.voted) {
    if (r.lieRevealed) return `<p class="muted">Voting closed before you guessed.</p>`;
    return `<p>Which story is the lie? Your guess stays hidden until the teller reveals.</p>
      ${picker("vote", r.id)}
      <button class="btn primary" data-action="vote" data-round="${r.id}" ${off}>Lock my guess</button>`;
  }
  if (!r.lieRevealed) {
    return `<p>🔒 Your guess${r.voteSecret ? ` (#${r.voteSecret.choice})` : ""} is locked. Waiting for the teller to reveal.</p>${secretBackup(r.voteSecret)}`;
  }
  if (!mv.revealed) {
    if (!r.voteSecret) {
      return manualForm("vote", r.id, "This browser doesn't have the secret for your guess. Enter the number and secret to reveal.");
    }
    return `<p>The lie is out. Reveal your guess (#${r.voteSecret.choice}) to score.</p>
      <button class="btn primary" data-action="reveal-vote" data-round="${r.id}" ${off}>Reveal my guess</button>`;
  }
  return mv.guess === r.lie
    ? `<p class="good">You guessed #${mv.guess}. Correct, +1!</p>`
    : `<p class="bad">You guessed #${mv.guess}. Fooled!</p>`;
}

function voterChip(v, r) {
  if (!v.revealed) return `<span class="chip">${who(v.addr)} · 🔒</span>`;
  return `<span class="chip ${v.correct ? "good" : "bad"}">${who(v.addr)} · #${v.guess} ${v.correct ? "✔" : "✘"}</span>`;
}

function renderRounds(rounds) {
  if (!rounds.length) {
    $("#rounds").innerHTML = `<div class="card empty">No rounds yet. Start the first one above.</div>`;
    return;
  }
  $("#rounds").innerHTML = rounds
    .map(
      (r) => `<article class="card round ${r.lieRevealed ? "closed" : "open"}">
        <header>
          <h3>Round #${r.id}</h3>
          <span class="status">${r.lieRevealed ? `Lie was story #${r.lie}` : "Voting open"}</span>
        </header>
        <p class="meta">Teller: ${who(r.teller)} · ${r.voteCount} ${r.voteCount === 1 ? "guess" : "guesses"}</p>
        <div class="chips">${r.voters.map((v) => voterChip(v, r)).join("") || `<span class="muted">No guesses yet.</span>`}</div>
        <div class="actions">${roundActions(r)}</div>
      </article>`
    )
    .join("");
}

function renderStart() {
  const off = state.busy ? "disabled" : "";
  $("#start-card").innerHTML = state.account
    ? `<h2>Your turn to tell</h2>
       <p>Tell your three stories out loud. Then pick which one is the lie. Only its hash goes on-chain, so nobody can see it, and you can't change it later.</p>
       ${picker("lie", 0)}
       <button class="btn primary big" data-action="start" ${off}>Lock the lie and start a round</button>`
    : `<h2>Join the game</h2>
       <p>Connect MetaMask, or pick a test account at the top right, to start a round or guess.</p>`;
}

function renderSide(view) {
  const mine = state.account && view.board.find((b) => isMe(b.addr));
  $("#me-card").innerHTML = state.account
    ? `<h2>You</h2>
       <p class="big-score">${mine ? mine.score : 0}<small> pts</small></p>
       <p class="muted">${esc(label(state.account))} · ${esc(short(state.account))}${mine && mine.winner ? " · 👑 leading" : ""}</p>`
    : `<h2>You</h2><p class="muted">Not connected.</p>`;

  $("#board").innerHTML = view.board.length
    ? `<ol class="board">${view.board
        .map(
          (b) => `<li class="${b.winner ? "win" : ""} ${isMe(b.addr) ? "me" : ""}">
            <span class="name">${b.winner ? "👑 " : ""}${who(b.addr)}</span><span class="pts">${b.score}</span></li>`
        )
        .join("")}</ol>
       <p class="muted small">${view.topScore > 0 ? `Top score ${view.topScore}. Ties share the crown.` : "No points yet."}</p>`
    : `<p class="muted">Nobody has played yet.</p>`;

  const lines = view.events
    .slice(-12)
    .reverse()
    .map((e) => {
      const id = Number(e.args.roundId);
      switch (e.name) {
        case "RoundStarted": return `${who(e.args.teller)} started round #${id} and locked a lie`;
        case "VoteCommitted": return `${who(e.args.voter)} locked a guess in round #${id}`;
        case "LieRevealed": return `Round #${id}: the lie was story #${e.args.lie} (${e.args.votesCast} guesses)`;
        case "VoteRevealed":
          return `${who(e.args.voter)} guessed #${e.args.guess} in round #${id}: ${e.args.correct ? "correct" : "fooled"}`;
        default: return "";
      }
    });
  $("#feed").innerHTML = lines.length ? lines.map((l) => `<li>${l}</li>`).join("") : `<li class="muted">Nothing yet.</li>`;
}

function renderWallet() {
  const options = state.nodeAccounts
    .slice(0, 10)
    .map(
      (a, i) =>
        `<option value="${a}" ${state.mode === "local" && same(a, state.account) ? "selected" : ""}>Acct #${i} · ${short(a)}</option>`
    )
    .join("");
  $("#wallet").innerHTML = `
    ${state.account
      ? `<div class="who"><span class="dot"></span><div><b>${esc(label(state.account))}</b>
           <small>${state.mode === "metamask" ? "MetaMask" : "Test account"} · ${esc(short(state.account))}</small></div></div>`
      : ""}
    <button class="btn ${state.mode === "metamask" ? "" : "primary"}" data-action="connect">${
      state.mode === "metamask" ? "Reconnect MetaMask" : "Connect MetaMask"
    }</button>
    <label class="local">or play as
      <select data-action="local">
        <option value="">test account…</option>${options}
      </select>
    </label>`;
}

// Redraw from the last loaded data, keeping anything typed into secret boxes.
function render() {
  if (!state.view) return;
  const kept = {};
  document.querySelectorAll("[data-keep]").forEach((el) => (kept[el.dataset.keep] = el.value));
  const focused = document.activeElement?.dataset?.keep;

  renderStart();
  renderRounds(state.view.rounds);
  renderSide(state.view);

  document.querySelectorAll("[data-keep]").forEach((el) => {
    if (kept[el.dataset.keep]) el.value = kept[el.dataset.keep];
    if (el.dataset.keep === focused) el.focus();
  });
}

// ---------- clicks ----------
document.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-action]");
  if (!btn || btn.tagName === "SELECT") return;
  const id = Number(btn.dataset.round);
  switch (btn.dataset.action) {
    case "connect": return connectMetaMask();
    case "pick":
      state.picks[`${btn.dataset.kind}:${btn.dataset.round}`] = Number(btn.dataset.choice);
      return render();
    case "start": return startRound();
    case "vote": return commitVote(id);
    case "reveal-lie": return revealLie(id);
    case "reveal-vote": return revealVote(id);
    case "manual-reveal-lie": {
      const m = readManual("lie", id);
      return m && revealLie(id, m);
    }
    case "manual-reveal-vote": {
      const m = readManual("vote", id);
      return m && revealVote(id, m);
    }
  }
});

document.addEventListener("change", (ev) => {
  if (ev.target.dataset.action === "local") useLocalAccount(ev.target.value);
});

init();
