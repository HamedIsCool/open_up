// Browser-friendly ESM import
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/** Supabase */
const supabaseUrl = 'https://nbsonhgndxligrwfeqth.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ic29uaGduZHhsaWdyd2ZlcXRoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTQ4NDI4MDIsImV4cCI6MjA3MDQxODgwMn0.esuIFTMn22m_o8Z5WR-1dnTvVjHOAzWfH5SBcfbVPxY'
const supabase = createClient(supabaseUrl, supabaseKey)

/** State */
let state = {
  sessionId: null,
  flowMode: 'roundRobin',
  players: [],      // names (local)
  playerIds: [],    // ids (db)
  savedCount: 0,
  currentIndex: 0,  // round-robin pointer
  category: '',
  depth: '',
  currentPrompt: null,      // { id, prompt_text }
  selectedResponderId: null // which player answers now
}

/** Elements */
const steps = [
  document.getElementById('step1'),
  document.getElementById('step2'),
  document.getElementById('step3'),
  document.getElementById('step4')
]

const els = {
  // step 1
  startBtn: document.getElementById('startBtn'),

  // step 2
  flowMode: document.getElementById('flowMode'),
  toStep3:  document.getElementById('toStep3'),
  backTo1:  document.getElementById('backTo1'),

  // step 3
  playerName:   document.getElementById('playerName'),
  addPlayerBtn: document.getElementById('addPlayerBtn'),
  playerTags:   document.getElementById('playerTags'),
  toStep4:      document.getElementById('toStep4'),
  backTo2:      document.getElementById('backTo2'),

  // step 4 (play)
  category: document.getElementById('category'),
  depth:    document.getElementById('depth'),
  responderChips: document.getElementById('responderChips'),
  drawBtn:        document.getElementById('drawBtn'),
  answeredBtn:    document.getElementById('answeredBtn'),
  passBtn:        document.getElementById('passBtn'),
  promptText:     document.getElementById('promptText'),
  status:         document.getElementById('status'),
  backTo3:        document.getElementById('backTo3'),

  // global
  errorBox: document.getElementById('errorBox')
}

/** Helpers */
function showStep(n) { steps.forEach((s, i) => i === (n - 1) ? s.classList.remove('hidden') : s.classList.add('hidden')) }
function setError(msg) { if (!msg) { els.errorBox.classList.add('hidden'); els.errorBox.textContent = ''; return; } els.errorBox.textContent = msg; els.errorBox.classList.remove('hidden'); }
function setStatus(msg) { els.status.textContent = msg || ''; }
function highlightFlowCard(flow) { document.querySelectorAll('.flow-card').forEach(card => { card.style.outline = card.dataset.flow === flow ? '2px solid #111827' : 'none' }) }

/* ---------- Step 1 ---------- */
els.startBtn.onclick = () => { setError(''); showStep(2); }

/* ---------- Step 2: Create session ---------- */
els.toStep3.onclick = async () => {
  try {
    setError('')
    state.flowMode = els.flowMode.value
    const { data, error } = await supabase.from('sessions').insert([{ flow_mode: state.flowMode }]).select().single()
    if (error) throw error
    state.sessionId = data.id
    highlightFlowCard(state.flowMode)
    showStep(3); checkPlayersContinue()
  } catch (err) { console.error(err); setError('Could not create session. Check Supabase policies & console.') }
}
els.backTo1.onclick = () => { showStep(1); }

/* ---------- Step 3: Players ---------- */
els.addPlayerBtn.onclick = () => {
  setError('')
  const name = els.playerName.value.trim()
  if (!name) return
  state.players.push(name)
  els.playerName.value = ''
  renderPlayerTags()
  checkPlayersContinue()
}
els.playerName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); els.addPlayerBtn.click(); } })
els.playerTags.addEventListener('click', (e) => {
  const btn = e.target.closest('.x'); if (!btn) return
  const idx = Number(btn.dataset.index)
  state.players.splice(idx, 1)
  renderPlayerTags()
  checkPlayersContinue()
})
function renderPlayerTags() {
  els.playerTags.innerHTML = ''
  state.players.forEach((name, idx) => {
    const tag = document.createElement('div')
    tag.className = 'tag'
    tag.innerHTML = `<span>${name}</span><button class="x" data-index="${idx}" aria-label="Remove ${name}">×</button>`
    els.playerTags.appendChild(tag)
  })
}
function checkPlayersContinue() { els.toStep4.disabled = state.players.length < 2 }

els.toStep4.onclick = async () => {
  try {
    setError('')
    if (state.players.length < 2) return
    // Avoid duplicates when going back/forward: only insert new names beyond savedCount
    const newNames = state.players.slice(state.savedCount)
    if (newNames.length > 0) {
      const rows = newNames.map(n => ({ session_id: state.sessionId, name: n }))
      const { data, error } = await supabase.from('players').insert(rows).select()
      if (error) throw error
      state.playerIds = state.playerIds.concat(data.map(r => r.id))
      state.savedCount = state.players.length
    }
    await loadCategories()
    // Default selections
    state.category = els.category.value
    state.depth = els.depth.value
    setupResponderChips()
    lockChipsIfRoundRobin()
    resetPromptArea()
    setStatus(`Category: ${state.category} • Depth: ${state.depth}`)
    showStep(4)
  } catch (err) { console.error(err); setError('Could not add players. Check Supabase.') }
}
els.backTo2.onclick = () => { showStep(2); }

/* ---------- Step 4: Play ---------- */
els.category.onchange = () => { state.category = els.category.value; resetPromptArea(); setStatus(`Category: ${state.category} • Depth: ${state.depth}`) }
els.depth.onchange    = () => { state.depth    = els.depth.value;    resetPromptArea(); setStatus(`Category: ${state.category} • Depth: ${state.depth}`) }

els.drawBtn.onclick = async () => {
  try {
    setError('')
    const { data, error } = await supabase
      .from('prompts')
      .select('id, prompt_text')
      .eq('category', state.category)
      .eq('depth', state.depth)
    if (error) throw error
    if (!data || data.length === 0) {
      els.promptText.textContent = 'No prompts found for this category & depth.'
      els.answeredBtn.disabled = true; els.passBtn.disabled = true; return
    }
    const random = data[Math.floor(Math.random() * data.length)]
    state.currentPrompt = random
    els.promptText.textContent = random.prompt_text
    els.answeredBtn.disabled = false; els.passBtn.disabled = false
    ensureResponderSelected()
    setStatus(`Responder: ${currentResponderName()}`)
  } catch (err) { console.error(err); setError('Could not load a prompt. Check Supabase.') }
}

els.answeredBtn.onclick = async () => {
  if (!state.currentPrompt) return
  const playerId = currentResponderId()
  await saveRound(playerId, state.currentPrompt.id, true)
  if (state.flowMode === 'roundRobin') rotateResponderNext()
  await drawNextPrompt()
}

els.passBtn.onclick = async () => {
  if (!state.currentPrompt) return
  const playerId = currentResponderId()
  await saveRound(playerId, state.currentPrompt.id, false)
  rotateResponderNext() // keep same prompt
  setStatus(`Responder changed. Now: ${currentResponderName()}`)
}

els.backTo3.onclick = () => { showStep(3); }

/* ---------- Supabase ops ---------- */
async function loadCategories() {
  const { data, error } = await supabase.from('prompts').select('category')
  if (error) throw error
  const unique = [...new Set(data.map(d => d.category))].sort()
  els.category.innerHTML = ''
  unique.forEach(cat => {
    const opt = document.createElement('option')
    opt.value = cat; opt.textContent = cat
    els.category.appendChild(opt)
  })
  // Keep current depth or default
  els.depth.value = els.depth.value || 'light'
}

async function saveRound(player_id, prompt_id, answered) {
  try {
    const { error } = await supabase
      .from('rounds')
      .insert([{ session_id: state.sessionId, player_id, prompt_id, answered }])
    if (error) throw error
  } catch (err) { console.error(err); setError('Could not save round. Check Supabase.') }
}

async function drawNextPrompt() {
  try {
    const { data, error } = await supabase
      .from('prompts')
      .select('id, prompt_text')
      .eq('category', state.category)
      .eq('depth', state.depth)
    if (error) throw error
    if (!data || data.length === 0) {
      els.promptText.textContent = 'No more prompts found.'
      els.answeredBtn.disabled = true; els.passBtn.disabled = true; return
    }
    const random = data[Math.floor(Math.random() * data.length)]
    state.currentPrompt = random
    els.promptText.textContent = random.prompt_text
    els.answeredBtn.disabled = false; els.passBtn.disabled = false
    setStatus(`Responder: ${currentResponderName()}`)
  } catch (err) { console.error(err); setError('Could not load the next prompt.') }
}

/* ---------- Responder chips ---------- */
function setupResponderChips() {
  els.responderChips.innerHTML = ''
  state.players.forEach((name, idx) => {
    const id = state.playerIds[idx]
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'chip'
    chip.dataset.pid = id
    chip.textContent = name
    chip.onclick = () => { if (state.flowMode !== 'roundRobin') selectResponder(id) }
    els.responderChips.appendChild(chip)
  })
  const startId = state.playerIds[state.currentIndex] || state.playerIds[0]
  selectResponder(startId, true)
}
function lockChipsIfRoundRobin() {
  const isRR = state.flowMode === 'roundRobin'
  els.responderChips.querySelectorAll('.chip').forEach(ch => ch.classList.toggle('disabled', isRR))
}
function selectResponder(id, silent=false) {
  state.selectedResponderId = id
  els.responderChips.querySelectorAll('.chip').forEach(ch => {
    ch.classList.toggle('selected', ch.dataset.pid === id)
  })
  if (!silent) setStatus(`Responder: ${currentResponderName()}`)
}
function ensureResponderSelected() {
  if (!state.selectedResponderId) {
    const id = state.playerIds[state.currentIndex] || state.playerIds[0]
    selectResponder(id, true)
  }
}
function currentResponderId() { return state.selectedResponderId }
function currentResponderName() {
  const chip = els.responderChips.querySelector(`.chip.selected`)
  return chip ? chip.textContent : ''
}
function rotateResponderNext() {
  let idx = state.playerIds.indexOf(state.selectedResponderId)
  if (idx === -1) idx = 0
  idx = (idx + 1) % state.playerIds.length
  const nextId = state.playerIds[idx]
  selectResponder(nextId, true)
  state.currentIndex = idx
  lockChipsIfRoundRobin()
}

/* ---------- UI helpers ---------- */
function resetPromptArea() {
  state.currentPrompt = null
  els.promptText.textContent = 'Press “Draw Prompt” to begin.'
  els.answeredBtn.disabled = true
  els.passBtn.disabled = true
}
