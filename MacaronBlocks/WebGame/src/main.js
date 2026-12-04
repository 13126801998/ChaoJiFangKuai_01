const panelUrl = 'src/ui/panel.webp'
const btnUrl = 'src/ui/btn.png'
const curA = 'src/ui/cursor_arrow.png'
const curH = 'src/ui/cursor_hand.png'

/* ================= 配置 ================= */
const DEFAULTS = {
  balance: { spawnCount: 3, startCount: 5, kinds: 6, lineLength: 5 },
  feel: { stepMs: 45 },
}
const cfg = { balance: { ...DEFAULTS.balance }, feel: { ...DEFAULTS.feel } }
function applyConfig(c) {
  c = c || {}
  Object.assign(cfg.balance, DEFAULTS.balance, c.balance || {})
  Object.assign(cfg.feel, DEFAULTS.feel, c.feel || {})
  cfg.balance.kinds = clamp(Math.round(cfg.balance.kinds), 3, 6)
  cfg.balance.lineLength = clamp(Math.round(cfg.balance.lineLength), 4, 6)
  cfg.balance.spawnCount = clamp(Math.round(cfg.balance.spawnCount), 1, 5)
  cfg.balance.startCount = clamp(Math.round(cfg.balance.startCount), 3, 12)
  cfg.feel.stepMs = clamp(cfg.feel.stepMs, 15, 120)
  document.querySelectorAll('.lenTxt').forEach((e) => (e.textContent = cfg.balance.lineLength))
  document.querySelectorAll('.spawnTxt').forEach((e) => (e.textContent = cfg.balance.spawnCount))
  // 预告数量随投放数调整
  if (state && state.next) {
    while (state.next.length < cfg.balance.spawnCount) state.next.push(randKind())
    state.next = state.next.slice(0, cfg.balance.spawnCount).map((k) => (k >= cfg.balance.kinds ? randKind() : k))
    renderNext(false)
  }
}
window.addEventListener('muse:config-updated', (e) => applyConfig(e.detail))

/* ================= 常量 ================= */
const N = 9
const CELL = 68
const KINDS = ['green', 'yellow', 'blue', 'purple', 'pink', 'cyan']
const KIND_COLORS = [
  ['#8fd9a8', '#5fbf84', '#fff3dc'],
  ['#ffe066', '#f5c431', '#fff3dc'],
  ['#8cc4ff', '#5aa2f0', '#fff3dc'],
  ['#c7a3ff', '#9d78e8', '#fff3dc'],
  ['#ff8fb1', '#f2668f', '#fff3dc'],
  ['#7fe3ea', '#3fc3cf', '#fff3dc'],
]
const tileSrc = (k) => `assets/images/items/tile_${KINDS[k]}.webp`
const SAVE_KEY = 'save'
const PROG_KEY = 'progress'
const SET_KEY = 'settings'
const SAVE_VERSION = 1

function clamp(v, a, b) { return Math.max(a, Math.min(b, Number.isFinite(+v) ? +v : a)) }
const $ = (id) => document.getElementById(id)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function randKind() { return Math.floor(Math.random() * cfg.balance.kinds) }

/* ================= 状态 ================= */
let state = null // { grid:[81], next:[], score, combo, over }
let best = 0
let settings = { sound: true }
let selected = -1
let busy = false
const tileEls = new Map() // cellIndex -> element

/* ================= 存档 ================= */
function safeGet(k) { try { return localStorage.getItem(k) } catch { return null } }
function safeSet(k, v) { try { localStorage.setItem(k, v) } catch {} }
function safeDel(k) { try { localStorage.removeItem(k) } catch {} }
function loadJSON(k) {
  try {
    const raw = safeGet(k)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (!p || typeof p !== 'object' || p.version !== SAVE_VERSION || !p.data) return null
    return p.data
  } catch { return null }
}
function saveJSON(k, data) { safeSet(k, JSON.stringify({ version: SAVE_VERSION, data })) }
function loadAll() {
  const pr = loadJSON(PROG_KEY)
  best = pr ? Math.max(0, Math.floor(+pr.best || 0)) : 0
  const st = loadJSON(SET_KEY)
  settings = { sound: st ? st.sound !== false : true }
  const s = loadJSON(SAVE_KEY)
  if (s && Array.isArray(s.grid) && s.grid.length === N * N && Array.isArray(s.next) && !s.over) {
    const grid = s.grid.map((v) => (Number.isInteger(v) && v >= 0 && v < 6 ? v : -1))
    if (grid.some((v) => v < 0) || !s.rescueUsed) {
      return {
        grid,
        next: s.next.filter((v) => Number.isInteger(v) && v >= 0 && v < 6).slice(0, 5),
        score: Math.max(0, Math.floor(+s.score || 0)),
        combo: Math.max(0, Math.floor(+s.combo || 0)),
        over: false,
        items: {
          bomb: Math.max(0, Math.floor(+(s.items && s.items.bomb) || 0)),
          broom: Math.max(0, Math.floor(+(s.items && s.items.broom) || 0)),
          wand: Math.max(0, Math.floor(+(s.items && s.items.wand) || 0)),
          super: Math.max(0, Math.floor(+(s.items && s.items.super) || 0)),
        },
        nextDraw: (Math.floor(Math.max(0, Math.floor(+s.score || 0)) / DRAW_STEP) + 1) * DRAW_STEP,
        rescueUsed: !!s.rescueUsed,
      }
    }
  }
  return null
}
function saveGame() { if (state && !state.over) saveJSON(SAVE_KEY, state) }
function saveBest() { saveJSON(PROG_KEY, { best }) }
function saveSettings() { saveJSON(SET_KEY, settings) }

/* ================= 音频 ================= */
const Audio = {
  ctx: null, master: null, sfx: null, bgm: null, buffers: {}, bgmSrc: null, last: {},
  init() {
    if (this.ctx) return
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    this.ctx = new AC()
    const comp = this.ctx.createDynamicsCompressor()
    comp.connect(this.ctx.destination)
    this.master = this.ctx.createGain(); this.master.connect(comp)
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.master)
    this.bgm = this.ctx.createGain(); this.bgm.gain.value = 0.32; this.bgm.connect(this.master)
    this.setMute(!settings.sound)
  },
  async load(name, url) {
    try {
      const res = await fetch(url)
      const arr = await res.arrayBuffer()
      this.raw = this.raw || {}
      this.raw[name] = arr
    } catch {}
  },
  async decodeAll() {
    if (!this.ctx || !this.raw) return
    for (const [k, arr] of Object.entries(this.raw)) {
      if (this.buffers[k]) continue
      try { this.buffers[k] = await this.ctx.decodeAudioData(arr.slice(0)) } catch {}
    }
  },
  unlock() {
    this.init()
    if (!this.ctx) return
    if (this.ctx.state === 'suspended') this.ctx.resume()
    this.decodeAll().then(() => this.startBgm())
  },
  startBgm() {
    if (!this.ctx || this.bgmSrc || !this.buffers.bgm) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.buffers.bgm
    src.loop = true
    src.loopStart = 0.05
    src.loopEnd = Math.max(1, this.buffers.bgm.duration - 0.25)
    src.connect(this.bgm)
    src.start()
    this.bgmSrc = src
  },
  setMute(m) { if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.03) },
  play(name, vol = 1, rate = 1) {
    if (!this.ctx || !this.buffers[name]) return
    const s = this.ctx.createBufferSource(); s.buffer = this.buffers[name]; s.playbackRate.value = rate
    const g = this.ctx.createGain(); g.gain.value = vol
    s.connect(g); g.connect(this.sfx); s.start()
  },
  tone(freq, dur = 0.12, type = 'sine', vol = 0.25, slide = 0) {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const key = type + freq
    if (this.last[key] && now - this.last[key] < 0.04) return
    this.last[key] = now
    const o = this.ctx.createOscillator(); o.type = type
    o.frequency.setValueAtTime(freq, now)
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), now + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(vol, now + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    o.connect(g); g.connect(this.sfx); o.start(now); o.stop(now + dur + 0.02)
  },
  select() { this.tone(660, 0.1, 'triangle', 0.22, 220) },
  step(i) { this.tone(520 + (i % 6) * 40, 0.05, 'sine', 0.08) },
  land() { this.tone(240, 0.12, 'triangle', 0.3, -90) },
  deny() { this.tone(180, 0.18, 'square', 0.08, -60) },
  spawn(i) { this.tone(700 + i * 120, 0.09, 'sine', 0.16, 300) },
}
document.addEventListener('visibilitychange', () => {
  if (!Audio.ctx) return
  if (document.hidden) Audio.ctx.suspend()
  else Audio.ctx.resume()
})
window.addEventListener('pointerdown', () => Audio.unlock())
window.addEventListener('keydown', () => Audio.unlock())

/* ================= 预加载 ================= */
const keep = []
function loadImg(src) {
  return new Promise((res) => {
    const img = new Image()
    keep.push(img)
    img.onload = () => { (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => res(img)) }
    img.onerror = () => res(null)
    img.src = src
  })
}
async function boot() {
  const first = ['assets/images/backgrounds/bg_1280.jpg', 'assets/images/ui/logo_title.webp', btnUrl, ...KINDS.map((_, i) => tileSrc(i))]
  await Promise.all(first.map(loadImg))
  const loading = $('loading')
  loading.style.backgroundImage = `url(${first[0]})`
  $('bg').style.backgroundImage = `url(${first[0]})`
  $('loadLogo').src = first[1]
  $('logo').src = first[1]
  const bar = $('loadBar')
  KINDS.forEach((_, i) => {
    const im = document.createElement('img'); im.className = 'lt'; im.src = tileSrc(i); bar.appendChild(im)
  })
  loading.classList.add('ready1')

  const imgs = [
    panelUrl, curA, curH,
    'assets/images/ui/icon_star.webp', 'assets/images/ui/icon_crown.webp', 'assets/images/ui/icon_restart.webp',
    'assets/images/ui/icon_sound_on.webp', 'assets/images/ui/icon_sound_off.webp', 'assets/images/ui/icon_help.webp',
    'assets/images/items/item_bomb.webp', 'assets/images/items/item_broom.webp', 'assets/images/items/item_wand.webp', 'assets/images/items/item_super.webp',
  ]
  const audios = [['bgm', 'assets/audios/bgm.mp3'], ['clear', 'assets/audios/sfx_clear.mp3'], ['combo', 'assets/audios/sfx_combo.mp3'], ['over', 'assets/audios/sfx_gameover.mp3']]
  const total = imgs.length + audios.length
  let done = 0
  const lts = [...bar.children]
  const tick = () => {
    done++
    const lit = Math.round((done / total) * lts.length)
    lts.forEach((el, i) => { if (i < lit && !el.classList.contains('on')) el.classList.add('on') })
  }
  await Promise.all([
    ...imgs.map((s) => loadImg(s).then(tick)),
    ...audios.map(([k, u]) => Audio.load(k, u).then(tick)),
  ])
  document.querySelectorAll('img[data-src]').forEach((im) => (im.src = im.dataset.src))
  updateSoundIcon()

  const saved = loadAll()
  updateSoundIcon()
  const btn = $('btnStart')
  btn.textContent = saved ? '继续游戏' : '开始游戏'
  btn.disabled = false
  btn.onclick = () => {
    Audio.unlock()
    $('loading').classList.add('gone')
    if (saved) resumeGame(saved)
    else newGame()
  }
}

/* ================= 棋盘 DOM ================= */
function buildCells() {
  const wrap = $('cells')
  for (let i = 0; i < N * N; i++) {
    const c = document.createElement('div')
    const r = Math.floor(i / N), q = i % N
    c.className = 'cell' + ((r + q) % 2 ? ' alt' : '')
    c.dataset.i = i
    wrap.appendChild(c)
  }
  wrap.addEventListener('click', (e) => {
    const c = e.target.closest('.cell'); if (!c) return
    onCell(+c.dataset.i)
  })
  wrap.addEventListener('pointerover', (e) => {
    const c = e.target.closest('.cell'); if (!c) return
    onHover(+c.dataset.i)
  })
  wrap.addEventListener('pointerleave', () => clearHover())
}
const cellEl = (i) => $('cells').children[i]
const xy = (i) => [(i % N) * CELL, Math.floor(i / N) * CELL]
const center = (i) => { const [x, y] = xy(i); return [x + CELL / 2, y + CELL / 2] }

function makeTile(i, kind, anim) {
  const el = document.createElement('div')
  el.className = 'tile'
  el.innerHTML = `<div class="in"><img src="${tileSrc(kind)}" alt=""><div class="flash"></div></div>`
  const [x, y] = xy(i)
  el.style.transform = `translate(${x}px, ${y}px)`
  $('tiles').appendChild(el)
  tileEls.set(i, el)
  if (anim) retrigger(el, anim)
  return el
}
function retrigger(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls) }
function clearBoardDom() { $('tiles').innerHTML = ''; $('fx').innerHTML = ''; tileEls.clear(); document.querySelectorAll('.cell').forEach((c) => { c.classList.remove('selCell', 'canGo', 'aim', 'picked', 'reach'); c.innerHTML = '' }) }

/* ================= HUD ================= */
let shownScore = 0
let scoreAnim = 0
function setScore(v, animate) {
  const el = $('score')
  cancelAnimationFrame(scoreAnim)
  if (!animate) { shownScore = v; el.textContent = v; return }
  const from = shownScore, t0 = performance.now(), dur = 450
  const run = (t) => {
    const k = Math.min(1, (t - t0) / dur)
    shownScore = Math.round(from + (v - from) * (1 - Math.pow(1 - k, 3)))
    el.textContent = shownScore
    if (k < 1) scoreAnim = requestAnimationFrame(run)
  }
  scoreAnim = requestAnimationFrame(run)
  retrigger(el, 'bump')
}
function setBest() { $('best').textContent = best }
function renderNext(anim = true) {
  const row = $('nextRow'); row.innerHTML = ''
  const size = state.next.length > 3 ? Math.floor(186 / state.next.length) : 60
  state.next.forEach((k) => {
    const im = document.createElement('img'); im.className = 'nextTile' + (anim ? ' pop' : ''); im.src = tileSrc(k)
    im.style.width = im.style.height = size + 'px'
    row.appendChild(im)
  })
}
function showCombo(n) {
  const slot = $('comboSlot'); slot.innerHTML = ''
  if (n < 2) return
  const d = document.createElement('div'); d.className = 'comboBadge'
  d.innerHTML = `连击 <small>×</small>${n}`
  slot.appendChild(d)
}
function toast(msg) { const t = $('toast'); t.textContent = msg; retrigger(t, 'show') }
function bigStamp(msg) { const s = $('stamp'); s.textContent = msg; retrigger(s, 'show') }
function updateSoundIcon() { $('soundImg').src = settings.sound ? 'assets/images/ui/icon_sound_on.webp' : 'assets/images/ui/icon_sound_off.webp' }

/* ================= 游戏流程 ================= */
function emptyCells() { const a = []; state.grid.forEach((v, i) => v < 0 && a.push(i)); return a }
function makeNext() { return Array.from({ length: cfg.balance.spawnCount }, randKind) }

function newGame() {
  state = { grid: Array(N * N).fill(-1), next: makeNext(), score: 0, combo: 0, over: false, items: { bomb: 0, broom: 0, wand: 0, super: 0 }, nextDraw: DRAW_STEP, rescueUsed: false }
  if (aiming) cancelAim(true)
  selected = -1; busy = false
  clearBoardDom()
  $('board').classList.remove('over')
  setScore(0); setBest(); showCombo(0); clearReach(); renderItems()
  const empties = emptyCells()
  shuffle(empties)
  // 开局不直接成线
  let placed = 0
  for (const i of empties) {
    if (placed >= cfg.balance.startCount) break
    state.grid[i] = randKind()
    if (findLines([i]).length) { state.grid[i] = -1; continue }
    const el = makeTile(i, state.grid[i])
    el.firstChild.style.animationDelay = placed * 50 + 'ms'
    retrigger(el, 'pop')
    placed++
  }
  renderNext()
  saveGame()
  toast('点方块 → 点空格移动 · 横竖斜 ' + cfg.balance.lineLength + ' 个相同就消除')
}
function resumeGame(s) {
  state = s
  while (state.next.length < cfg.balance.spawnCount) state.next.push(randKind())
  selected = -1; busy = false
  clearBoardDom()
  state.grid.forEach((k, i) => { if (k >= 0) makeTile(i, k, 'pop') })
  // 旧存档兼容：补齐抽奖进度
  while (state.nextDraw <= state.score) state.nextDraw += DRAW_STEP
  setScore(state.score); setBest(); showCombo(state.combo); renderItems()
  if (emptyCells().length === 0) {
    busy = true
    setTimeout(async () => { await boardFull(); if (!state.over) saveGame(); busy = false }, 700)
  }
  renderNext()
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

function select(i) {
  if (selected >= 0 && tileEls.get(selected)) tileEls.get(selected).classList.remove('sel')
  if (selected >= 0) cellEl(selected).classList.remove('selCell')
  clearReach()
  selected = i
  if (i >= 0) {
    tileEls.get(i).classList.add('sel')
    cellEl(i).classList.add('selCell')
    selSparks(i)
    Audio.select()
  }
  clearHover()
}
// 选中后标出所有能走到的空格
function showReach(from) {
  const seen = new Uint8Array(N * N); const q = [from]; seen[from] = 1
  let d = 0
  while (q.length) {
    const c = q.shift(); const r = Math.floor(c / N), x = c % N
    const nb = []
    if (r > 0) nb.push(c - N); if (r < N - 1) nb.push(c + N); if (x > 0) nb.push(c - 1); if (x < N - 1) nb.push(c + 1)
    for (const n of nb) {
      if (seen[n] || state.grid[n] >= 0) continue
      seen[n] = 1; q.push(n)
      const ce = cellEl(n); ce.classList.add('canGo')
      const dot = document.createElement('i'); dot.className = 'dot'; dot.style.animationDelay = Math.min(300, d++ * 6) + 'ms'
      ce.appendChild(dot)
    }
  }
}
function clearReach() {
  document.querySelectorAll('.cell.canGo').forEach((c) => { c.classList.remove('canGo'); c.innerHTML = '' })
}
function selSparks(i) {
  const [x, y] = center(i)
  for (let k = 0; k < 6; k++) {
    const s = document.createElement('div'); s.className = 'selSpark'
    const a = (k / 6) * Math.PI * 2 + Math.random() * 0.4, d = 34 + Math.random() * 12
    s.style.left = x - 7 + 'px'; s.style.top = y - 7 + 'px'
    s.style.setProperty('--dx', Math.cos(a) * d + 'px'); s.style.setProperty('--dy', Math.sin(a) * d + 'px')
    s.addEventListener('animationend', () => s.remove())
    $('fx').appendChild(s)
  }
}

function onCell(i) {
  if (busy || !state || state.over) return
  if (aiming) { onAim(i); return }
  if (state.grid[i] >= 0) {
    select(selected === i ? -1 : i)
    return
  }
  if (selected < 0) return
  const path = findPath(selected, i)
  if (!path) {
    const c = cellEl(i); retrigger(c, 'deny'); Audio.deny()
    return
  }
  doMove(selected, i, path)
}

let hoverCell = -1
function onHover(i) {
  if (aiming) { aimPreview(i); return }
  if (busy || selected < 0 || state.grid[i] >= 0) { clearHover(); return }
  if (hoverCell === i) return
  clearHover()
  if (findPath(selected, i)) { cellEl(i).classList.add('reach'); hoverCell = i }
}
function clearHover() { if (hoverCell >= 0) cellEl(hoverCell).classList.remove('reach'); hoverCell = -1 }

function findPath(a, b) {
  const prev = new Int16Array(N * N).fill(-1)
  const seen = new Uint8Array(N * N)
  const q = [a]; seen[a] = 1
  while (q.length) {
    const c = q.shift()
    if (c === b) break
    const r = Math.floor(c / N), x = c % N
    const nb = []
    if (r > 0) nb.push(c - N); if (r < N - 1) nb.push(c + N)
    if (x > 0) nb.push(c - 1); if (x < N - 1) nb.push(c + 1)
    for (const n of nb) {
      if (seen[n] || state.grid[n] >= 0) continue
      seen[n] = 1; prev[n] = c; q.push(n)
    }
  }
  if (!seen[b]) return null
  const path = [b]
  let c = b
  while (c !== a) { c = prev[c]; path.push(c) }
  return path.reverse()
}

async function doMove(from, to, path) {
  busy = true
  clearHover()
  const el = tileEls.get(from)
  select(-1)
  const kind = state.grid[from]
  state.grid[from] = -1; state.grid[to] = kind
  tileEls.delete(from); tileEls.set(to, el)

  el.classList.add('moving')
  const stepMs = cfg.feel.stepMs
  const frames = path.map((c) => { const [x, y] = xy(c); return { transform: `translate(${x}px, ${y}px)` } })
  const dur = stepMs * (path.length - 1)
  const [tx, ty] = xy(to)
  el.style.transform = `translate(${tx}px, ${ty}px)`
  const stepTimer = setInterval(() => Audio.step(Math.random() * 6 | 0), Math.max(40, stepMs))
  try { await el.animate(frames, { duration: dur, easing: 'linear' }).finished } catch {}
  clearInterval(stepTimer)
  el.classList.remove('moving')
  retrigger(el, 'land')
  Audio.land()

  const lines = findLines([to])
  if (lines.length) {
    state.combo++
    await clearLines(lines, true)
    if (emptyCells().length === N * N) await spawn() // 清空棋盘时补充
  } else {
    if (state.combo > 0) { state.combo = 0; showCombo(0) }
    await sleep(80)
    await spawn()
  }
  if (!state.over) {
    saveGame()
    await runDraws()
  }
  busy = false
}

// 返回 [{cells:[...], dir}] ; 只查横竖
function findLines(origins) {
  const L = cfg.balance.lineLength
  const out = []
  const keyset = new Set()
  for (const o of origins) {
    const k = state.grid[o]; if (k < 0) continue
    const r = Math.floor(o / N), c = o % N
    for (const [dr, dc, dir] of [[0, 1, 'h'], [1, 0, 'v'], [1, 1, 'd'], [1, -1, 'a']]) {
      const cells = [o]
      const ok = (rr, cc) => rr >= 0 && rr < N && cc >= 0 && cc < N && state.grid[rr * N + cc] === k
      let rr = r - dr, cc = c - dc
      while (ok(rr, cc)) { cells.unshift(rr * N + cc); rr -= dr; cc -= dc }
      rr = r + dr; cc = c + dc
      while (ok(rr, cc)) { cells.push(rr * N + cc); rr += dr; cc += dc }
      if (cells.length >= L) {
        const key = dir + cells[0]
        if (!keyset.has(key)) { keyset.add(key); out.push({ cells, dir, kind: k }) }
      }
    }
  }
  return out
}

async function clearLines(lines, byPlayer) {
  const L = cfg.balance.lineLength
  const all = new Set()
  lines.forEach((l) => l.cells.forEach((c) => all.add(c)))
  const n = all.size
  let pts = 10 + Math.max(0, n - L) * n * 2
  const cross = lines.length > 1
  if (cross) pts = Math.round(pts * 1.5)
  const combo = byPlayer ? state.combo : 0
  if (combo > 1) pts = Math.round(pts * (1 + 0.5 * (combo - 1)))
  state.score += pts

  // 按连线顺序依次碎裂
  const order = [...all].sort((a, b) => {
    const l = lines[0].cells; return l.indexOf(a) - l.indexOf(b)
  })
  const kind = lines[0].kind
  Audio.play('clear', 0.9, 0.9 + Math.min(0.5, (n - L) * 0.08 + (combo > 1 ? (combo - 1) * 0.06 : 0)))
  order.forEach((c, idx) => {
    const el = tileEls.get(c)
    setTimeout(() => {
      if (!el) return
      el.classList.remove('land', 'pop', 'sel')
      el.classList.add('clearing')
      setTimeout(() => burstAt(c, state.grid[c] >= 0 ? state.grid[c] : kind), 110)
    }, idx * 40)
  })
  // 飘字位置 = 中心
  const mid = order[Math.floor(order.length / 2)]
  const [mx, my] = center(mid)
  const f = document.createElement('div'); f.className = 'floatScore'
  f.textContent = '+' + pts
  f.style.left = mx + 'px'; f.style.top = my + 'px'
  f.addEventListener('animationend', () => f.remove())
  $('fx').appendChild(f)

  const rare = n >= L + 2 || cross || combo >= 3
  if (byPlayer) showCombo(combo)
  await sleep(order.length * 40 + 380)
  order.forEach((c) => { const el = tileEls.get(c); if (el) el.remove(); tileEls.delete(c); state.grid[c] = -1 })
  setScore(state.score, true)
  if (state.score > best) { best = state.score; setBest(); saveBest() }
  if (rare) {
    retrigger($('board'), 'shake')
    bigStamp(cross ? '交叉消除!' : combo >= 3 ? `${combo} 连击!` : `${n} 连消!`)
    confetti(36)
    Audio.play('combo', 0.7)
  }
}

function burstAt(c, kind) {
  const [x, y] = center(c)
  const cols = KIND_COLORS[kind] || KIND_COLORS[0]
  const fx = $('fx')
  for (let i = 0; i < 9; i++) {
    const b = document.createElement('div')
    b.className = 'bit' + (i % 3 === 0 ? ' sq' : '')
    const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 60
    b.style.left = x - 5 + 'px'; b.style.top = y - 5 + 'px'
    b.style.background = cols[i % 3]
    b.style.setProperty('--dx', Math.cos(a) * d + 'px')
    b.style.setProperty('--dy', Math.sin(a) * d + 'px')
    b.style.setProperty('--r', (Math.random() * 540 - 270) + 'deg')
    b.addEventListener('animationend', () => b.remove())
    fx.appendChild(b)
  }
}

function confetti(n) {
  const box = $('confetti')
  const palette = ['#ff8fb1', '#8fd9a8', '#8cc4ff', '#ffe066', '#c7a3ff', '#7fe3ea']
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div'); c.className = 'conf'
    c.style.left = Math.random() * 1280 + 'px'
    c.style.background = palette[i % palette.length]
    c.style.setProperty('--t', 1.4 + Math.random() * 1.2 + 's')
    c.style.setProperty('--dx', (Math.random() * 200 - 100) + 'px')
    c.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg')
    c.style.animationDelay = Math.random() * 0.3 + 's'
    c.addEventListener('animationend', () => c.remove())
    box.appendChild(c)
  }
}

async function spawn() {
  const empties = shuffle(emptyCells())
  const placed = []
  state.next.forEach((k, idx) => {
    if (idx >= empties.length) return
    const i = empties[idx]
    state.grid[i] = k
    placed.push(i)
  })
  for (let j = 0; j < placed.length; j++) {
    const i = placed[j]
    makeTile(i, state.grid[i], 'pop')
    Audio.spawn(j)
    await sleep(90)
  }
  state.next = makeNext()
  renderNext()
  await sleep(200)
  const lines = findLines(placed)
  if (lines.length) await clearLines(lines, false)
  if (emptyCells().length === 0) await boardFull()
}

async function boardFull() {
  if (!state.rescueUsed) { await rescue(); if (emptyCells().length > 0) return }
  // 救场已用过：再次填满即游戏结束
  toast('棋盘再次填满，游戏结束')
  await gameOver()
}


async function gameOver() {
  if (aiming) cancelAim(true)
  state.over = true
  safeDel(SAVE_KEY)
  if (state.score > best) { best = state.score }
  saveBest(); setBest()
  $('board').classList.add('over')
  Audio.play('over', 0.9)
  await sleep(900)
  const ov = $('overOverlay')
  $('finalScore').textContent = '0'
  $('finalBest').textContent = best
  const rs = $('recordStamp'); rs.classList.remove('show')
  ov.hidden = false
  const isRecord = state.score > 0 && state.score >= best
  const t0 = performance.now(), dur = Math.min(1500, 400 + state.score * 2)
  const target = state.score
  const run = (t) => {
    const k = Math.min(1, (t - t0) / dur)
    $('finalScore').textContent = Math.round(target * (1 - Math.pow(1 - k, 3)))
    if (k < 1) requestAnimationFrame(run)
    else if (isRecord) { retrigger(rs, 'show'); confetti(60); Audio.play('combo', 0.8) }
  }
  setTimeout(() => requestAnimationFrame(run), 450)
}

/* ================= 救场：五连击清一色 ================= */
const COLOR_NAMES = ['绿色螺旋', '黄色花朵', '蓝色飞鸟', '紫色小怪兽', '粉色太阳', '青色雪花']
function rescue() {
  return new Promise((resolve) => {
    if (aiming) cancelAim(true)
    select(-1)
    const ov = $('rescueOverlay'), row = $('rescueColors'), pips = [...document.querySelectorAll('#rescuePips .pip')]
    const counts = Array(6).fill(0); state.grid.forEach((v) => v >= 0 && counts[v]++)
    row.innerHTML = ''
    let pick = -1, taps = 0, done = false
    const setPips = () => pips.forEach((p, j) => p.classList.toggle('on', j < taps))
    $('rescueTip').textContent = '选一种颜色，连点它 5 次！'
    setPips()
    counts.forEach((n, k) => {
      if (!n) return
      const b = document.createElement('button'); b.className = 'rColor'
      b.innerHTML = `<img src="${tileSrc(k)}" alt=""><span>×${n}</span>`
      b.onclick = () => {
        if (done) return
        if (pick !== k) {
          pick = k; taps = 0
          row.querySelectorAll('.rColor').forEach((x) => x.classList.toggle('picked', x === b))
        }
        taps++
        setPips()
        retrigger(b, 'tap')
        retrigger($('rescuePanel'), 'tapShake')
        Audio.tone(500 + taps * 120, 0.09, 'triangle', 0.22, 200)
        $('rescueTip').textContent = taps < 5 ? `${COLOR_NAMES[k]}：再点 ${5 - taps} 次！` : `清除全部${COLOR_NAMES[k]}！`
        if (taps >= 5) {
          done = true
          setTimeout(async () => {
            ov.hidden = true
            state.rescueUsed = true
            await clearColor(k)
            saveGame()
            resolve()
          }, 380)
        }
      }
      row.appendChild(b)
    })
    Audio.play('combo', 0.7)
    ov.hidden = false
  })
}
async function clearColor(k) {
  const cells = []; state.grid.forEach((v, i) => v === k && cells.push(i))
  retrigger($('board'), 'bigShake')
  bigStamp('清一色!')
  confetti(50)
  Audio.play('clear', 1, 0.85)
  cells.forEach((c, idx) => {
    const el = tileEls.get(c)
    setTimeout(() => {
      if (!el) return
      el.classList.remove('land', 'pop', 'sel'); el.classList.add('clearing')
      setTimeout(() => burstAt(c, k), 110)
    }, idx * 35)
  })
  await sleep(cells.length * 35 + 420)
  cells.forEach((c) => { const el = tileEls.get(c); if (el) el.remove(); tileEls.delete(c); state.grid[c] = -1 })
}

/* ================= 道具 ================= */
const ITEM_KEYS = ['bomb', 'broom', 'wand', 'super']
const ITEM_NAMES = { bomb: '炸弹', broom: '清理扫帚', wand: '魔法棒', super: '超级炸弹' }
const ITEM_TIPS = {
  bomb: '点棋盘任意位置，炸掉 2×2 共 4 格的方块',
  broom: '依次点两个方块，把它们清掉',
  wand: '点一个方块，把它清掉',
  super: '点棋盘任意位置，炸掉 3×3 共 9 格的方块',
}
const DRAW_STEP = 100
let aiming = null // { item, picked:[] }
let aimCells = []

function totalItems() { return ITEM_KEYS.reduce((s, k) => s + (state.items[k] || 0), 0) }
function renderItems(gainKey) {
  if (!state) return
  document.querySelectorAll('.itemSlot').forEach((b) => {
    const k = b.dataset.item, n = state.items[k] || 0
    b.querySelector('.cnt').textContent = n
    b.classList.toggle('empty', n <= 0)
    b.classList.toggle('active', !!aiming && aiming.item === k)
    if (gainKey === k) retrigger(b, 'gain')
  })
  $('drawLeft').textContent = Math.max(0, state.nextDraw - state.score)
  const prevMark = state.nextDraw - DRAW_STEP
  $('drawFill').style.width = clamp(((state.score - prevMark) / DRAW_STEP) * 100, 0, 100) + '%'
}
function flashItems() { document.querySelectorAll('.itemSlot:not(.empty)').forEach((b) => retrigger(b, 'gain')) }

function startAim(item) {
  if (busy || !state || state.over) return
  if ((state.items[item] || 0) <= 0) { toast('还没有' + ITEM_NAMES[item] + '，每得 ' + DRAW_STEP + ' 分可以抽一次'); return }
  if (aiming && aiming.item === item) { cancelAim(); return }
  select(-1)
  cancelAim(true)
  aiming = { item, picked: [] }
  $('board').classList.add('aiming')
  $('itemBannerTxt').textContent = ITEM_NAMES[item] + '：' + ITEM_TIPS[item]
  $('itemBanner').hidden = false
  retrigger($('itemBanner'), 'pulse')
  showGhost(item)
  Audio.tone(880, 0.12, 'triangle', 0.2, 300)
  renderItems()
}
function cancelAim(silent) {
  clearAimCells()
  document.querySelectorAll('.cell.picked').forEach((c) => c.classList.remove('picked'))
  aiming = null
  $('board').classList.remove('aiming')
  $('itemBanner').hidden = true
  hideGhost()
  renderItems()
  if (!silent) Audio.tone(400, 0.08, 'sine', 0.12, -100)
}
function clearAimCells() { aimCells.forEach((c) => cellEl(c).classList.remove('aim')); aimCells = [] }
function bombArea(i) {
  let r = Math.floor(i / N), c = i % N
  if (r >= N - 1) r = N - 2
  if (c >= N - 1) c = N - 2
  return [r * N + c, r * N + c + 1, (r + 1) * N + c, (r + 1) * N + c + 1]
}
function superArea(i) {
  const r = clamp(Math.floor(i / N), 1, N - 2), c = clamp(i % N, 1, N - 2)
  const out = []
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) out.push((r + dr) * N + c + dc)
  return out
}
const areaOf = (item, i) => (item === 'super' ? superArea(i) : bombArea(i))
function aimPreview(i) {
  clearAimCells()
  if (!aiming || busy) return
  if (aiming.item === 'bomb' || aiming.item === 'super') aimCells = areaOf(aiming.item, i)
  else if (state.grid[i] >= 0 && !aiming.picked.includes(i)) aimCells = [i]
  aimCells.forEach((c) => cellEl(c).classList.add('aim'))
}
async function onAim(i) {
  const a = aiming
  if (a.item === 'bomb' || a.item === 'super') {
    const area = areaOf(a.item, i).filter((c) => state.grid[c] >= 0)
    if (!area.length) { retrigger(cellEl(i), 'deny'); Audio.deny(); return }
    await useItem(a.item, area, i)
  } else {
    if (state.grid[i] < 0) { retrigger(cellEl(i), 'deny'); Audio.deny(); return }
    if (a.picked.includes(i)) { a.picked = a.picked.filter((x) => x !== i); cellEl(i).classList.remove('picked'); return }
    a.picked.push(i)
    cellEl(i).classList.add('picked')
    Audio.select()
    const need = a.item === 'broom' ? 2 : 1
    const blocks = state.grid.filter((v) => v >= 0).length
    if (a.picked.length >= Math.min(need, blocks)) await useItem(a.item, a.picked.slice(), i)
    else $('itemBannerTxt').textContent = '清理扫帚：再点一个方块'
  }
}
/* ---------- 道具特效 ---------- */
const ITEM_ICON = { bomb: 'assets/images/items/item_bomb.webp', broom: 'assets/images/items/item_broom.webp', wand: 'assets/images/items/item_wand.webp', super: 'assets/images/items/item_super.webp' }
function fxScale() { return $('cells').getBoundingClientRect().width / (N * CELL) || 1 }
function clientToFx(x, y) {
  const r = $('fx').getBoundingClientRect(), k = fxScale()
  return [(x - r.left) / k, (y - r.top) / k]
}
function fxEl(cls, x, y, html = '') {
  const d = document.createElement('div'); d.className = cls
  d.style.left = x + 'px'; d.style.top = y + 'px'
  if (html) d.innerHTML = html
  $('fx').appendChild(d)
  return d
}
function autoRemove(el, ms) { setTimeout(() => el.remove(), ms) }
function itemLabel(text, x, y, color) {
  const d = fxEl('itemLabel', x, y); d.textContent = text; d.style.color = color
  autoRemove(d, 1100)
}
// 道具从道具栏飞到目标位置
async function flyIcon(item, tx, ty, size = 84) {
  const slot = document.querySelector(`.itemSlot[data-item="${item}"] img`)
  const sr = slot.getBoundingClientRect()
  const [sx, sy] = clientToFx(sr.left + sr.width / 2, sr.top + sr.height / 2)
  const d = fxEl('flyIcon', 0, 0, `<img src="${ITEM_ICON[item]}" alt="">`)
  d.style.width = d.style.height = size + 'px'
  const mx = (sx + tx) / 2, my = Math.min(sy, ty) - 120
  const pt = (x, y, sc, r) => ({ transform: `translate(${x - size / 2}px, ${y - size / 2}px) scale(${sc}) rotate(${r}deg)` })
  Audio.tone(500, 0.32, 'sine', 0.14, 700)
  try {
    await d.animate([pt(sx, sy, 0.6, 0), pt(mx, my, 1.25, item === 'bomb' || item === 'super' ? 200 : -25), pt(tx, ty, 1, item === 'bomb' || item === 'super' ? 360 : 0)],
      { duration: 420, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' }).finished
  } catch {}
  return d
}
function puff(x, y, n, colors, dist = 50, cls = 'bit') {
  for (let i = 0; i < n; i++) {
    const b = fxEl(cls + (i % 3 === 0 && cls === 'bit' ? ' sq' : ''), x - 5, y - 5)
    const a = Math.random() * Math.PI * 2, d = dist * (0.5 + Math.random())
    b.style.background = colors[i % colors.length]
    b.style.setProperty('--dx', Math.cos(a) * d + 'px'); b.style.setProperty('--dy', Math.sin(a) * d + 'px')
    b.style.setProperty('--r', (Math.random() * 540 - 270) + 'deg')
    b.addEventListener('animationend', () => b.remove())
  }
}
function removeCells(cells) {
  cells.forEach((c) => { const el = tileEls.get(c); if (el) el.remove(); tileEls.delete(c); state.grid[c] = -1 })
}

async function fxBomb(cells, focus, isSuper = false) {
  const area = isSuper ? superArea(focus) : bombArea(focus)
  const span = isSuper ? 3 : 2
  const minR = Math.min(...area.map((c) => Math.floor(c / N))), minC = Math.min(...area.map((c) => c % N))
  const cx = (minC + span / 2) * CELL, cy = (minR + span / 2) * CELL
  // 目标区域警示框
  const warn = fxEl('bombWarn' + (isSuper ? ' super' : ''), minC * CELL, minR * CELL); autoRemove(warn, 1000)
  warn.style.width = warn.style.height = span * CELL + 'px'
  if (isSuper) { const mc = fxEl('magicCircle big', cx, cy); autoRemove(mc, 1300) }
  const icon = await flyIcon(isSuper ? 'super' : 'bomb', cx, cy, isSuper ? 120 : 96)
  icon.classList.add('fuse')
  // 引信嘶嘶
  for (let i = 0; i < 5; i++) setTimeout(() => { Audio.tone(1800 + Math.random() * 800, 0.05, 'square', 0.05); puff(cx + 22, cy - 40, 2, ['#ffe066', '#ff8f4a'], 22, 'spk') }, i * 80)
  await sleep(450)
  icon.remove()
  // 爆炸
  const flash = document.createElement('div'); flash.className = 'screenFlash'; $('world').appendChild(flash); autoRemove(flash, 500)
  const bs = isSuper ? 4.6 : 3
  const boom = fxEl('boom' + (isSuper ? ' super' : ''), cx, cy); boom.style.width = boom.style.height = CELL * bs + 'px'; boom.style.margin = `${-CELL * bs / 2}px 0 0 ${-CELL * bs / 2}px`; autoRemove(boom, 600)
  const ring = fxEl('shock' + (isSuper ? ' super' : ''), cx, cy); autoRemove(ring, 700)
  const ring2 = fxEl('shock s2', cx, cy); autoRemove(ring2, 800)
  if (isSuper) {
    const ring3 = fxEl('shock s3', cx, cy); autoRemove(ring3, 1000)
    for (let i = 0; i < 10; i++) {
      const st = fxEl('magicStar', cx, cy); const a = (i / 10) * Math.PI * 2
      st.style.setProperty('--dx', Math.cos(a) * 170 + 'px'); st.style.setProperty('--dy', Math.sin(a) * 170 + 'px')
      autoRemove(st, 1100)
    }
    bigStamp('超级炸弹!')
    confetti(40)
  }
  puff(cx, cy, isSuper ? 44 : 26, isSuper ? ['#c79bff', '#ff8fb1', '#8cc4ff', '#ffe066', '#fff'] : ['#ffe066', '#ff8f4a', '#ff6f9c', '#fff'], isSuper ? 220 : 150)
  retrigger($('board'), 'bigShake')
  itemLabel(isSuper ? '轰隆!!' : '轰!', cx, cy - 20, isSuper ? '#a35ce8' : '#ff6a3d')
  Audio.tone(70, 0.55, 'sawtooth', 0.4, -40)
  Audio.tone(140, 0.3, 'square', 0.15, -100)
  Audio.play('clear', 1, 0.7)
  cells.forEach((c) => {
    const el = tileEls.get(c); if (!el) return
    const [x, y] = center(c)
    el.classList.remove('land', 'pop', 'sel')
    el.animate([{ transform: el.style.transform + ' scale(1)', opacity: 1 },
      { transform: `translate(${x - CELL / 2 + (x - cx) * 1.4}px, ${y - CELL / 2 + (y - cy) * 1.4 - 30}px) rotate(${Math.random() * 300 - 150}deg) scale(.3)`, opacity: 0 }],
      { duration: 480, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'forwards' })
    burstAt(c, state.grid[c])
  })
  // 焦痕
  const scorch = fxEl('scorch', cx, cy); autoRemove(scorch, 1400)
  if (isSuper) { scorch.style.transform = 'scale(1.5)' }
  await sleep(500)
  removeCells(cells)
}

async function fxBroom(cells) {
  const [x0, y0] = center(cells[0])
  const icon = await flyIcon('broom', x0 + 18, y0 - 18, 90)
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]; const [x, y] = center(c)
    if (i > 0) {
      try { await icon.animate([{ transform: getComputedStyle(icon).transform }, { transform: `translate(${x + 18 - 45}px, ${y - 18 - 45}px)` }], { duration: 260, easing: 'ease-in-out', fill: 'forwards' }).finished } catch {}
    }
    // 扫两下
    icon.classList.remove('sweep'); void icon.offsetWidth; icon.classList.add('sweep')
    Audio.tone(2400, 0.18, 'sawtooth', 0.04, -1800)
    setTimeout(() => Audio.tone(2200, 0.18, 'sawtooth', 0.04, -1600), 180)
    const trail = fxEl('sweepTrail', x, y); autoRemove(trail, 700)
    await sleep(200)
    const el = tileEls.get(c)
    if (el) {
      el.classList.remove('land', 'pop', 'sel')
      el.animate([{ transform: el.style.transform + ' rotate(0)', opacity: 1 },
        { transform: `translate(${x - CELL / 2 + 90}px, ${y - CELL / 2 - 20}px) rotate(80deg) scale(.4)`, opacity: 0 }],
        { duration: 380, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' })
    }
    puff(x - 10, y + 20, 10, ['#f3dcb0', '#fff3d6', '#e8c98f'], 55, 'dust')
    puff(x, y, 6, KIND_COLORS[state.grid[c]] || KIND_COLORS[0], 60)
    itemLabel('唰!', x, y - 26, '#3fae7a')
    await sleep(230)
  }
  Audio.play('clear', 0.7, 1.25)
  try { await icon.animate([{ opacity: 1 }, { opacity: 0, transform: getComputedStyle(icon).transform + ' translateY(-30px)' }], { duration: 250, fill: 'forwards' }).finished } catch {}
  icon.remove()
  removeCells(cells)
}

async function fxWand(cells) {
  const c = cells[0]; const [x, y] = center(c)
  const circle = fxEl('magicCircle', x, y); autoRemove(circle, 1300)
  const icon = await flyIcon('wand', x + 26, y - 40, 86)
  icon.classList.add('wave')
  Audio.tone(1320, 0.12, 'sine', 0.14)
  setTimeout(() => Audio.tone(1760, 0.12, 'sine', 0.14), 110)
  setTimeout(() => Audio.tone(2349, 0.25, 'sine', 0.14), 220)
  await sleep(360)
  const beam = fxEl('starBeam', x, y); autoRemove(beam, 800)
  const el = tileEls.get(c)
  if (el) {
    el.classList.remove('land', 'pop', 'sel')
    el.animate([{ transform: el.style.transform + ' scale(1)', opacity: 1, filter: 'brightness(1)' },
      { transform: el.style.transform + ' scale(1.25) rotate(-10deg)', opacity: 1, filter: 'brightness(2.2)', offset: 0.35 },
      { transform: el.style.transform + ' scale(0) rotate(180deg)', opacity: 0, filter: 'brightness(3)' }],
      { duration: 520, easing: 'ease-in', fill: 'forwards' })
  }
  for (let i = 0; i < 8; i++) {
    const st = fxEl('magicStar', x, y); const a = (i / 8) * Math.PI * 2
    st.style.setProperty('--dx', Math.cos(a) * 70 + 'px'); st.style.setProperty('--dy', Math.sin(a) * 70 + 'px')
    st.style.animationDelay = '180ms'
    autoRemove(st, 1100)
  }
  itemLabel('叮!', x, y - 30, '#b678f0')
  Audio.play('clear', 0.6, 1.4)
  await sleep(560)
  try { await icon.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished } catch {}
  icon.remove()
  removeCells(cells)
}

async function useItem(item, cells, focus) {
  busy = true
  state.items[item]--
  cancelAim(true)
  hideGhost()
  renderItems()
  const slot = document.querySelector(`.itemSlot[data-item="${item}"]`)
  retrigger(slot, 'used')
  if (item === 'bomb') await fxBomb(cells, focus)
  else if (item === 'super') await fxBomb(cells, focus, true)
  else if (item === 'broom') await fxBroom(cells)
  else await fxWand(cells)
  renderItems()
  saveGame()
  busy = false
}

/* 瞄准时跟随鼠标的道具虚影 */
let ghost = null
function showGhost(item) {
  hideGhost()
  ghost = fxEl('aimGhost', -999, -999, `<img src="${ITEM_ICON[item]}" alt="">`)
}
function hideGhost() { if (ghost) ghost.remove(); ghost = null }
function moveGhost(e) {
  if (!ghost) return
  const [x, y] = clientToFx(e.clientX, e.clientY)
  ghost.style.left = x + 'px'; ghost.style.top = y + 'px'
}

// 每 DRAW_STEP 分抽一次，可能连续多次
async function runDraws() {
  while (!state.over && state.score >= state.nextDraw) {
    state.nextDraw += DRAW_STEP
    const got = await drawOnce()
    state.items[got] = (state.items[got] || 0) + 1
    renderItems(got)
    saveGame()
  }
  renderItems()
}
/* ---------- 糖果老虎机 ---------- */
const SLOT_SYMS = [0, 1, 2, 3, 4, 5, 6] // 0-5 方块图腾，6 = 7
const SLOT_H = 124
const slotSrc = (k) => (k === 6 ? 'assets/images/items/item_super.webp' : tileSrc(k))
function pickOutcome() {
  const r = window.__forceSlot != null ? window.__forceSlot : Math.random()
  window.__forceSlot = null
  const shuffle3 = (arr) => shuffle(arr)
  if (r < 0.05) return { reward: 'super', syms: [6, 6, 6] }
  if (r < 0.22) { const k = Math.floor(Math.random() * 6); return { reward: 'bomb', syms: [k, k, k] } }
  if (r < 0.55) {
    const a = Math.floor(Math.random() * 7); let b
    do { b = Math.floor(Math.random() * 7) } while (b === a)
    return { reward: 'broom', syms: shuffle3([a, a, b]) }
  }
  const pool = shuffle([0, 1, 2, 3, 4, 5, 6])
  return { reward: 'wand', syms: pool.slice(0, 3) }
}
function fillStrip(strip, list) {
  strip.innerHTML = list.map((k) => `<div class="sym${k === 6 ? ' seven' : ''}"><img src="${slotSrc(k)}" alt=""></div>`).join('')
}
function initReels() {
  document.querySelectorAll('#reels .strip').forEach((st) => {
    fillStrip(st, [Math.floor(Math.random() * 7)])
    st.style.transform = 'translateY(0)'
  })
}
function buildLights() {
  const box = $('slotLights')
  if (box.childElementCount) return
  for (let i = 0; i < 14; i++) { const l = document.createElement('i'); box.appendChild(l) }
}
function drawOnce() {
  return new Promise((resolve) => {
    const ov = $('drawOverlay'), btn = $('btnDraw'), res = $('drawResult'), mach = $('slotMachine')
    buildLights()
    initReels()
    mach.classList.remove('spinning', 'win', 'jackpot')
    document.querySelectorAll('.pay').forEach((p) => p.classList.remove('hit'))
    res.innerHTML = '&nbsp;'
    btn.textContent = '拉一下!'
    btn.disabled = false
    ov.hidden = false
    Audio.play('combo', 0.6)
    const pull = async () => {
      btn.disabled = true; btn.onclick = null; $('lever').onclick = null
      retrigger($('lever'), 'pulled')
      mach.classList.add('spinning')
      Audio.tone(220, 0.25, 'sawtooth', 0.12, 300)
      const out = pickOutcome()
      const strips = [...document.querySelectorAll('#reels .strip')]
      const ticker = setInterval(() => Audio.tone(900 + Math.random() * 300, 0.03, 'square', 0.04), 70)
      const anims = strips.map((st, i) => {
        const cur = +(st.querySelector('.sym img') ? 0 : 0)
        const n = 16 + i * 7
        const list = [Math.floor(Math.random() * 7)]
        for (let j = 1; j < n; j++) list.push(Math.floor(Math.random() * 7))
        // 第三轴前两轴是 7 时制造悬念：多转几圈
        list.push(out.syms[i])
        fillStrip(st, list)
        const dist = (list.length - 1) * SLOT_H
        const dur = 1100 + i * 550 + (i === 2 && out.syms[0] === out.syms[1] ? 600 : 0)
        const anim = st.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-dist - 18}px)`, offset: 0.92 }, { transform: `translateY(${-dist}px)` }],
          { duration: dur, easing: 'cubic-bezier(.15,.6,.3,1)', fill: 'forwards' })
        return anim.finished.then(() => {
          st.style.transform = `translateY(${-dist}px)`
          retrigger(st.parentElement, 'stop')
          Audio.tone(out.syms[i] === 6 ? 1046 : 330 + i * 110, 0.12, 'triangle', 0.25, -40)
          if (i === 1 && out.syms[0] === out.syms[1]) {
            mach.classList.add('tease')
            $('drawResult').textContent = out.syms[0] === 6 ? '7 7 … ?!' : '两个一样了!'
          }
        }).catch(() => {})
      })
      await Promise.all(anims)
      clearInterval(ticker)
      mach.classList.remove('spinning', 'tease')
      const idx = { bomb: 0, broom: 1, wand: 2, super: 3 }[out.reward]
      document.querySelectorAll('.pay')[idx].classList.add('hit')
      // 高亮中奖符号
      const syms = strips.map((st) => st.lastElementChild)
      if (out.reward === 'bomb' || out.reward === 'super') syms.forEach((e) => e.classList.add('lit'))
      else if (out.reward === 'broom') {
        const dup = out.syms.find((k, j) => out.syms.indexOf(k) !== j)
        syms.forEach((e, j) => out.syms[j] === dup && e.classList.add('lit'))
      } else syms.forEach((e) => e.classList.add('lit'))
      if (out.reward === 'super') {
        mach.classList.add('jackpot')
        res.textContent = '大奖！获得 超级炸弹!'
        bigStamp('超级大奖!')
        confetti(90)
        Audio.play('combo', 1)
        setTimeout(() => Audio.play('combo', 1, 1.25), 300)
      } else {
        mach.classList.add('win')
        res.textContent = '获得 ' + ITEM_NAMES[out.reward] + '!'
        Audio.play('combo', 0.9)
        confetti(out.reward === 'bomb' ? 50 : 24)
      }
      btn.textContent = '收下'
      btn.disabled = false
      btn.onclick = () => { ov.hidden = true; resolve(out.reward) }
    }
    btn.onclick = pull
    $('lever').onclick = pull
  })
}

/* ================= 按钮 ================= */
function bindUI() {
  $('btnRestart').onclick = () => {
    if (busy) return
    if (!state || state.over) { newGame(); return }
    $('confirmOverlay').hidden = false
  }
  $('btnNo').onclick = () => { $('confirmOverlay').hidden = true }
  $('btnYes').onclick = () => { $('confirmOverlay').hidden = true; safeDel(SAVE_KEY); newGame() }
  $('btnSound').onclick = () => {
    settings.sound = !settings.sound; saveSettings(); updateSoundIcon()
    Audio.unlock(); Audio.setMute(!settings.sound)
  }
  $('btnHelp').onclick = () => { $('helpOverlay').hidden = false }
  $('btnHelpClose').onclick = () => { $('helpOverlay').hidden = true }
  $('helpOverlay').addEventListener('click', (e) => { if (e.target.id === 'helpOverlay') $('helpOverlay').hidden = true })
  $('btnAgain').onclick = () => { $('overOverlay').hidden = true; newGame() }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (aiming) cancelAim(); select(-1); $('helpOverlay').hidden = true } })
  document.querySelectorAll('.itemSlot').forEach((b) => (b.onclick = () => startAim(b.dataset.item)))
  $('btnItemCancel').onclick = () => cancelAim()
  $('board').addEventListener('pointermove', moveGhost)
  $('board').addEventListener('pointerleave', () => { if (ghost) { ghost.style.left = '-999px' } })
  // 右键也可取消选中/道具
  $('board').addEventListener('contextmenu', (e) => { e.preventDefault(); if (aiming) cancelAim(); else select(-1) })
}

/* ================= 启动 ================= */
applyConfig(window.__museGameConfig)
buildCells()
bindUI()
boot()

// QA 钩子
window.__game = {
  get state() { return state },
  get busy() { return busy },
  click: (i) => onCell(i),
  rescue: () => rescue(),
  findLines: (o) => findLines(o),
  get aiming() { return aiming },
  giveItems() { state.items = { bomb: 2, broom: 2, wand: 2, super: 2 }; renderItems() },
  setScore(v) { state.score = v; setScore(v) },
  draws: () => runDraws(),
  setGrid(g) { state.grid = g.slice(); clearBoardDom(); state.grid.forEach((k, i) => k >= 0 && makeTile(i, k)) },
}

