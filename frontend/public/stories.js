// The draft is private to this browser profile. Each account gets its own draft.
import { $, state, esc, isMe, toast } from './game.js'

function draftKey(account) {
  return `btm:${state.cfg.address}:${account.toLowerCase()}:draft`
}

function fields() {
  return Array.from(document.querySelectorAll('#start-card textarea'))
}

export function saveDraft() {
  const owner = $('#start-card').dataset.owner
  const draft = fields().map((field) => field.value)
  localStorage.setItem(draftKey(owner), JSON.stringify(draft))
}

export function clearDraft(account) {
  localStorage.removeItem(draftKey(account))
  if (isMe(account))
    fields().forEach((field) => {
      field.value = ''
    })
}

function loadDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(state.account)))
    if (Array.isArray(draft) && draft.length === 3) return draft
  } catch {
    // A damaged draft should never prevent a player from joining.
  }
  return ['', '', '']
}

export function storyEditor() {
  const examples = [
    'I fell asleep during a quiz.',
    'I can solve a cube in a minute.',
    'I once joined the wrong class.',
  ]
  const inputs = loadDraft().map(
    (text, i) => `
    <label class="story-field">
      <span>Story ${i + 1}</span>
      <textarea rows="2" placeholder="Example: ${examples[i]}">${esc(
      text,
    )}</textarea>
    </label>`,
  )
  return `<h2>Your turn to tell</h2>
    <p>Write two truths and a lie, or leave all three blank to play out loud.</p>
    <fieldset class="story-editor">
      <legend>Draft stories</legend>
      ${inputs.join('')}
      <p class="muted small">Drafts save in this browser. Starting a round makes the text public and permanent on this local chain. Keep personal details out.</p>
      <strong>Which story is the lie?</strong>
      <div class="lie-picker"></div>
      <button class="btn primary big" data-action="start">Lock the lie and start a round</button>
    </fieldset>`
}

// Solidity checks byte lengths, so count UTF-8 bytes here too, including emoji.
export function readStories() {
  const stories = fields().map((field) => field.value.trim())
  if (stories.every((text) => !text)) return []
  const invalid = stories.findIndex(
    (text) => !text || new TextEncoder().encode(text).length > 512,
  )
  if (invalid !== -1) {
    fields()[invalid].focus()
    toast(
      `Story ${
        invalid + 1
      } needs 1 to 512 bytes. Fill all three or leave all blank.`,
      'err',
    )
    return null
  }
  return stories
}

export function storyList(round) {
  if (!round.stories) return ''
  const rows = round.stories.map((text, i) => {
    const lie = round.lieRevealed && round.lie === i + 1
    return `<li class="${lie ? 'lie' : ''}">${esc(text)}${
      lie ? ' <strong>· Lie</strong>' : ''
    }</li>`
  })
  const edit = state.view.phase === 'tell' && isMe(state.view.current) && isMe(round.teller)
    ? `<button class="btn" data-action="edit-copy" data-round="${round.id}">Edit as new round</button>`
    : ''
  return `<ol class="story-list">${rows.join('')}</ol>${edit}`
}

// Editing makes a copy. Players who have voted keep their original round.
export function editCopy(id) {
  const round = state.view.rounds.find((item) => item.id === id)
  if (!round?.stories || !isMe(round.teller)) return
  const inputs = fields()
  if (
    inputs.some((field) => field.value.trim()) &&
    !confirm('Replace your current draft?')
  )
    return
  inputs.forEach((field, i) => {
    field.value = round.stories[i]
  })
  saveDraft()
  delete state.picks['lie:0']
  $('#start-card')
    .querySelectorAll('.pick')
    .forEach((button) => {
      button.classList.remove('on')
      button.setAttribute('aria-pressed', 'false')
    })
  inputs[0].focus()
  toast(`Copied round ${id}. Edit the stories and pick a new lie.`)
}
