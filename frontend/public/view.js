// Render the current snapshot. All transactions are handled in actions.js.
import { $, state, winningScore, short, same, isMe, esc, label, who } from './game.js'
import { storyEditor, storyList } from './stories.js'

// ---------- drawing the page ----------
function picker(kind, roundId) {
  const chosen = state.picks[`${kind}:${roundId}`]
  return `<div class="picker" role="group">
    ${[1, 2, 3]
      .map(
        (n) => `<button type="button" class="pick ${
          chosen === n ? 'on' : ''
        }" data-action="pick" data-kind="${kind}" data-round="${roundId}" data-choice="${n}" aria-pressed="${
          chosen === n
        }" aria-label="Story ${n}">
          <small>Story</small>${n}</button>`,
      )
      .join('')}
  </div>`
}

function secretBackup(saved) {
  if (!saved) return ''
  return `<details class="backup"><summary>Backup of your secret</summary>
    <p>Only needed to reveal from another browser. Number <b>${
      saved.choice
    }</b>, secret:</p>
    <code>${esc(saved.secret)}</code></details>`
}

function manualForm(kind, roundId, why) {
  return `<div class="manual">
    <p class="muted">${why}</p>
    ${picker(kind, roundId)}
    <input type="text" spellcheck="false" placeholder="Secret: 0x…" data-keep="secret-${kind}-${roundId}">
    <button class="btn primary" data-action="manual-reveal-lie" data-round="${roundId}" ${state.busy ? 'disabled' : ''}>Reveal</button>
  </div>`
}

function roundActions(r) {
  const off = state.busy ? 'disabled' : ''
  const { phase, current, rounds } = state.view
  if (r !== rounds[0] || phase === 'tell' || phase === 'finished') return ''
  if (!isMe(current)) {
    if (state.mode === 'metamask') return secretBackup(r.lieSecret)
    return ''
  }

  if (isMe(r.teller)) {
    if (!r.lieSecret) return manualForm('lie', r.id, 'Enter your locked number and secret.')
    return `<button class="btn primary" data-action="reveal-lie" data-round="${r.id}" ${off}>Reveal the lie and score</button>
      ${secretBackup(r.lieSecret)}`
  }
  if (phase === 'guess') {
    return `<p>Which story is the lie?</p><p class="muted small">Guesses stay off the game screen but are visible in local blockchain transactions.</p>
      ${picker('vote', r.id)}
      <button class="btn primary" data-action="vote" data-round="${r.id}" ${off}>Lock my guess</button>`
  }
  return ''
}

function voterChip(v) {
  if (v.correct === null) return `<span class="chip">${who(v.addr)} &middot; Locked</span>`
  return `<span class="chip ${v.correct ? 'good' : 'bad'}">${who(v.addr)} &middot; ${v.correct ? 'Correct +1' : 'Fooled'}</span>`
}

function renderRounds(rounds) {
  if (state.view.phase === 'setup') {
    $('#rounds').innerHTML = ''
    return
  }
  if (!rounds.length) {
    $(
      '#rounds',
    ).innerHTML = `<div class="card empty">No rounds yet. Start the first one above.</div>`
    return
  }
  $('#rounds').innerHTML = rounds
    .map(
      (r) => `<article class="card round ${r.lieRevealed ? 'closed' : 'open'}">
        <header>
          <h3>Round ${r.id}</h3>
          <span class="status">${
            r.lieRevealed ? `Lie was story ${r.lie}` : state.view.phase === 'lie' ? 'Guesses locked' : 'Voting open'
          }</span>
        </header>
        <p class="meta">Teller: ${who(r.teller)} · ${r.voteCount} ${
        r.voteCount === 1 ? 'guess' : 'guesses'
      }</p>
        ${r.lieRevealed ? `<p>Teller points earned: <b>${r.voters.filter(v => v.correct === false).length}</b></p>` : ''}
        ${storyList(r)}
        <div class="chips">${
          r.voters.map(voterChip).join('') ||
          `<span class="muted">No guesses yet.</span>`
        }</div>
        <div class="actions">${roundActions(r)}</div>
      </article>`,
    )
    .join('')
}

function setup() {
  const { roster, busy, nodeAccounts, account } = state
  const choices = [...nodeAccounts]
  if (account && !choices.includes(account.toLowerCase())) choices.unshift(account.toLowerCase())
  const wrongWallet = state.mode === 'metamask' && roster.length && !isMe(roster[0])
  return `<h2>Choose players &middot; ${roster.length} of 5</h2>
    <p>Pick 2 to 5 players in turn order. The first player tells first. Tap a name again to remove it.</p>
    <div class="roster">${choices.map(addr => {
      const index = roster.indexOf(addr)
      return `<button class="btn" data-action="select-player" data-address="${addr}"
        aria-pressed="${index >= 0}" title="${addr}"
        ${busy || (index < 0 && roster.length >= 5) ? 'disabled' : ''}>
        ${index >= 0 ? (index + 1) + ' &middot; ' : ''}${esc(label(addr))}</button>`
    }).join('')}</div>
    <p>${roster.map(addr => esc(label(addr))).join(' &rarr; ')}</p>
    ${roster.length >= 2 ? `<p><strong>${winningScore(roster.length)} points to win</strong> with ${roster.length} players.</p>` : ''}
    <p class="muted small">The lineup stays fixed for this game.</p>
    ${wrongWallet ? '<p>Connect the first player&rsquo;s wallet to start.</p>' : ''}
    <button class="btn primary big" data-action="begin"
      ${busy || roster.length < 2 || wrongWallet ? 'disabled' : ''}>Start game</button>`
}

function renderStart() {
  const card = $('#start-card')
  const { phase, current, players } = state.view
  if (phase !== 'tell' || !isMe(current)) {
    delete card.dataset.owner
    if (phase === 'setup') {
      card.innerHTML = setup()
      return
    }
    if (phase === 'finished') {
      const { board, topScore, target, rounds } = state.view
      const winners = board.filter(player => player.winner).map(player => esc(label(player.addr)))
      card.innerHTML = `<div class="finish" role="status">
        <strong>Game over &middot; Round ${rounds.length}</strong>
        <h2>${winners.join(' &amp; ')} ${winners.length > 1 ? 'share the win' : 'wins'}!</h2>
        <p>Winning score <b>${topScore}</b> &middot; Target <b>${target}</b></p>
      </div>`
      return
    }
    const task = { tell: 'Tell three stories', guess: 'Lock a guess', lie: 'Reveal the lie' }
    const local = state.nodeAccounts.includes(current.toLowerCase())
    card.innerHTML = `<h2>${esc(label(current))}&rsquo;s turn &middot; ${task[phase]}</h2>
      <div class="chips">${players.map(addr => `<span class="chip ${same(addr, current) ? 'good' : ''}">${esc(label(addr))}</span>`).join('')}</div>
      ${isMe(current) ? '<p>Continue in the latest round below.</p>' :
        local && state.mode !== 'metamask'
          ? `<button class="btn primary" data-action="take-turn" ${state.busy ? 'disabled' : ''}>Play as ${esc(label(current))}</button>`
          : '<p>Switch to the active player&rsquo;s wallet to continue.</p>'}`
    return
  }

  // Keep the textareas in place while new blocks arrive so typing never loses focus.
  if (card.dataset.owner !== state.account) {
    card.dataset.owner = state.account
    card.innerHTML = storyEditor()
  }
  card.querySelector('fieldset').disabled = state.busy
  card.querySelector('.lie-picker').innerHTML = picker('lie', 0)
}

function renderSide(view) {
  const finished = view.phase === 'finished'
  const mine = state.account && view.board.find((b) => isMe(b.addr))
  $('#me-card').innerHTML = state.account
    ? `<h2>You</h2>
       <p class="big-score">${mine ? mine.score : 0}<small> pts</small></p>
       <p class="muted">${esc(label(state.account))} · ${esc(
        short(state.account),
      )}${mine?.winner ? (finished ? ' &middot; Winner' : ' &middot; Leading') : ''}</p>`
    : `<h2>You</h2><p class="muted">Not connected.</p>`

  $('#board').innerHTML = view.board.length
    ? `<p><strong>${finished ? 'Final scores' : view.target + ' points to win'}</strong></p>
       <ol class="board">${view.board
        .map(
          (b) => `<li class="${b.winner ? 'win' : ''} ${
            isMe(b.addr) ? 'me' : ''
          }">
            <span class="name">${b.winner ? '👑 ' : ''}${who(
            b.addr,
          )}</span><span class="pts">${b.score}</span></li>`,
        )
        .join('')}</ol>
       <p class="muted small">${
         view.topScore > 0
           ? `Top score ${view.topScore}. Ties share the crown.`
           : 'No points yet.'
       }</p>`
    : `<p class="muted">Nobody has played yet.</p>`

  const lines = view.events
    .filter((event) => event.name !== "StoriesPublished")
    .slice(-12)
    .reverse()
    .map((e) => {
      const id = Number(e.args.roundId)
      switch (e.name) {
        case 'RoundStarted':
          return `${who(e.args.teller)} started round ${id} and locked a lie`
        case 'VoteCommitted':
          return `${who(e.args.voter)} locked a guess in round ${id}`
        case 'LieRevealed':
          return `Round ${id}: the lie was story ${e.args.lie} (${e.args.votesCast} guesses)`
        case 'VoteScored':
          return `${who(e.args.voter)} ${e.args.correct ? 'scored +1' : 'was fooled'} in round ${id}`
        default:
          return ''
      }
    })
  $('#feed').innerHTML = lines.length
    ? lines.map((l) => `<li>${l}</li>`).join('')
    : `<li class="muted">Nothing yet.</li>`
}

function renderWallet() {
  const players = state.view?.players
  const options = state.nodeAccounts
    .filter(addr => !players?.length || players.some(player => same(player, addr)))
    .map(
      (a) =>
        `<option value="${a}" ${
          state.mode === 'local' && same(a, state.account) ? 'selected' : ''
        }>${esc(label(a))} · ${short(a)}</option>`,
    )
    .join('')
  $('#wallet').innerHTML = `
    ${
      state.account
        ? `<div class="who"><span class="dot"></span><div><b>${esc(
            label(state.account),
          )}</b>
           <small>${
             state.mode === 'metamask' ? 'MetaMask' : 'Test account'
           } · ${esc(short(state.account))}</small></div></div>`
        : ''
    }
    <button class="btn ${
      state.mode === 'metamask' ? '' : 'primary'
    }" data-action="connect">${
    state.mode === 'metamask' ? 'Reconnect MetaMask' : 'Connect MetaMask'
  }</button>
    <label class="local">or play as
      <select data-action="local">
        <option value="">test account…</option>${options}
      </select>
    </label>`
}

// Redraw from the last loaded data, keeping anything typed into secret boxes.
function render() {
  if (!state.view) return
  renderWallet()
  $('.layout').classList.toggle('setup', state.view.phase === 'setup')
  document.querySelectorAll('#wallet select, #wallet button').forEach(control => {
    control.disabled = state.busy
  })
  const kept = {}
  document
    .querySelectorAll('[data-keep]')
    .forEach((el) => (kept[el.dataset.keep] = el.value))
  const focused = document.activeElement?.dataset?.keep

  renderStart()
  renderRounds(state.view.rounds)
  renderSide(state.view)

  document.querySelectorAll('[data-keep]').forEach((el) => {
    if (kept[el.dataset.keep]) el.value = kept[el.dataset.keep]
    if (el.dataset.keep === focused) el.focus()
  })
}


export { render, renderWallet }
