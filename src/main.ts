import './style.css'
import { factorize, factorsAt, type Factorization } from './factorize'
import { createLayout, swapped, type Layout } from './layout'
import { Renderer, greenBlocks, type Camera, stageColors, timeline, type RGB, type Timeline } from './renderer'
import { equationParts, explanation, isSorted } from './text'
import { setupTooltips } from './tooltip'

const N_MAX = 10000
const MOVE_MS = 1400
const PAUSE_MS = 1100
/** Durée d'un échange de facteurs : chaque point va droit à sa nouvelle place. */
const SWAP_MS = 1100
/** Durée de l'onde verte d'un nombre premier. */
const GLOW_MS = 900
/** Durée d'un mouvement de loupe animé (retour à la vue d'ensemble, zoom de l'invitation). */
const CAMERA_MS = 400
/** En dessous de ce rayon à l'écran (px), on invite à zoomer. */
const SMALL_DOT = 1.5
/** Durée d'affichage de l'invitation à zoomer. */
const ZOOM_HINT_MS = 6000

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const speed = () => Number(document.querySelector<HTMLInputElement>('input[name="speed"]:checked')?.value ?? 1)
const form = $<HTMLFormElement>('form')
const input = $<HTMLInputElement>('n')
const error = $('error')
const equationEl = $('equation')
const explanationEl = $('explanation')
const slider = $<HTMLInputElement>('slider')
const ticks = $('ticks')
const prev = $<HTMLButtonElement>('prev')
const next = $<HTMLButtonElement>('next')
const first = $<HTMLButtonElement>('first')
const lastButton = $<HTMLButtonElement>('last')
const rewind = $<HTMLButtonElement>('rewind')
const forward = $<HTMLButtonElement>('forward')
const play = $<HTMLButtonElement>('play')
const legend = $<HTMLInputElement>('legend')
const canvas = $<HTMLCanvasElement>('canvas')
const random = $<HTMLButtonElement>('random')
const resetZoom = $<HTMLButtonElement>('reset-zoom')
const zoomHint = $<HTMLButtonElement>('zoom-hint')

const renderer = new Renderer(canvas)
const tooltips = setupTooltips()
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

let f: Factorization
let last = 0
let layout: Layout
let colors: RGB[][] = []
/**
 * Ordre des facteurs à l'étape orderStage, en indices dans l'ordre croissant.
 * Les autres étapes sont dans l'ordre croissant : on y revient en changeant d'étape.
 */
let order: number[] = [0]
let orderStage = 0
/** Les étapes, celle d'indice orderStage dans l'ordre choisi. */
let sweep: Timeline
/** Échange de facteurs en cours : s va de 0 à 1. */
let swap: { tl: Timeline; s: number } | null = null
/** Position du curseur : seule source de vérité de l'affichage hors échange. */
let t = 0
let shownKey = ''
let shownStage = -1
/** Pendant un échange à la dernière étape : facteur (indice croissant) qui perd le vert. */
let fadeFrom: number | null = null
/** Rang du facteur choisi en premier pour un échange, en attente du second. */
let selected: number | null = null
/** Rangs échangés à relier par l'arc fléché, le temps de l'animation. */
let arcBetween: [number, number] | null = null
let target: number | null = null
/** Vitesse du déplacement vers target, en étapes par durée MOVE_MS : plus grande pour Début et Fin. */
let rate = 1
let playing = false
let pauseLeft = 0
let frame = 0
let previousTime = 0
let pulseAfterSwap = false
/** Horloge de l'onde verte, indépendante du réglage de vitesse. */
let previousTimeRaw = 0
/** Mouvement de loupe animé : s va de 0 à 1 ; `then` part à l'arrivée (un échange en attente). */
let camera: { from: Camera; to: Camera; s: number; then?: () => void } | null = null
/** L'invitation à zoomer n'apparaît qu'une fois par N. */
let zoomInvited = false
let zoomHintTimer = 0

/** On échange à l'arrêt, sur une étape exacte. */
const canSwap = () => !swap && !camera && !playing && target === null && Number.isInteger(t)

const identity = (stage: number) => Array.from({ length: stage + 1 }, (_, i) => i)

function rebuildSweep() {
  const frames = [...layout.stages]
  frames[orderStage] = layout.orderFrame(orderStage, order)
  sweep = timeline(frames, colors)
  if (last > 0) greenBlocks(sweep, [last])
}

/** Repart de l'ordre croissant à l'étape `stage`. */
function resetOrder(stage: number) {
  const permuted = !isSorted(order)
  order = identity(stage)
  orderStage = stage
  if (permuted) rebuildSweep()
}

/** Ordre affiché à une étape : celui choisi si c'est l'étape de l'échange, sinon croissant. */
const orderAt = (stage: number) => (stage === orderStage ? order : identity(stage))

function paint() {
  if (swap) renderer.draw(swap.tl, swap.s)
  else renderer.draw(sweep, t)
}

const isPrimeN = () => f.n > 1 && last === 0

/** Nombre en vert « premier » ; `pulse` le fait battre une fois. */
function primeSpan(text: string, pulse: boolean) {
  const span = document.createElement('span')
  span.textContent = text
  span.className = pulse ? 'prime pulse' : 'prime'
  return span
}

/** `arrived` : on vient d'arriver sur cette étape (et pas seulement de changer l'ordre). */
function renderEquation(stage: number, arrived: boolean) {
  const { factors, pending, compact } = equationParts(f, stage, orderAt(stage))
  const focused = (document.activeElement as HTMLElement | null)?.dataset.index
  const final = stage === last && factors.length > 1
  const nodes: (Node | string)[] = []
  if (isPrimeN()) {
    const badge = document.createElement('span')
    badge.className = 'badge'
    badge.textContent = 'premier'
    nodes.push(primeSpan(String(f.n), arrived), ' ', badge)
  } else nodes.push(String(f.n))
  if (factors.length > 1) {
    nodes.push(' = ')
    factors.forEach((x, i) => {
      if (i > 0) nodes.push(' × ')
      // Chaque facteur est un bouton : un clic le choisit, un clic sur un autre les échange.
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'factor'
      button.textContent = String(x)
      button.dataset.index = String(i)
      button.addEventListener('click', () => pickFactor(i))
      // À la fin, le dernier terme a un statut à part : c'est ce que contient chaque petit cercle,
      // et il est premier. Le vert suit cette position quand on échange les facteurs.
      const id = orderAt(stage)[i]
      if (final && i === factors.length - 1) {
        button.classList.add('prime', 'last')
        if (arrived) button.classList.add('pulse')
        if (fadeFrom !== null) button.classList.add('fade-in')
      } else if (final && id === fadeFrom) button.classList.add('fade-out')
      else if (i === pending) button.classList.add('rest')
      nodes.push(button)
    })
  }
  if (compact) {
    nodes.push(' = ')
    compact.forEach(([p, e], i) => {
      if (i > 0) nodes.push(' × ')
      nodes.push(String(p))
      if (e > 1) {
        const sup = document.createElement('sup')
        sup.textContent = String(e)
        nodes.push(sup)
      }
    })
  }
  equationEl.replaceChildren(...nodes)
  equationEl.style.setProperty('--fade', `${SWAP_MS / speed()}ms`)
  fadeFrom = null
  selected = null
  if (arcBetween) drawArc(...arcBetween)
  updateFactors()
  if (focused) equationEl.querySelector<HTMLElement>(`[data-index="${focused}"]`)?.focus()
}

/** État des facteurs cliquables : actifs à l'arrêt, sélection, infobulles et noms accessibles. */
function updateFactors() {
  const buttons = [...equationEl.querySelectorAll<HTMLButtonElement>('.factor')]
  const enabled = canSwap() && buttons.length > 1
  if (!enabled) selected = null
  buttons.forEach((b, i) => {
    const x = b.textContent
    const tip = !enabled ? x
      : selected === null ? `Choisir ${x} pour l’échanger`
      : selected === i ? 'Annuler'
      : `Échanger ${buttons[selected].textContent} et ${x}`
    b.dataset.tip = tip
    b.setAttribute('aria-label', tip)
    b.setAttribute('aria-disabled', String(!enabled))
    b.setAttribute('aria-pressed', String(selected === i))
    if (!enabled) delete b.dataset.tip
  })
}

/** Premier clic : choisit un facteur ; second clic : l'échange avec celui-ci (ou annule). */
function pickFactor(i: number) {
  if (!canSwap()) return
  if (selected === null) selected = i
  else if (selected === i) selected = null
  else {
    const a = selected
    selected = null
    startSwap(Math.min(a, i), Math.max(a, i))
    return
  }
  updateFactors()
}

const SVG = 'http://www.w3.org/2000/svg'

/** Arc fléché au-dessus de l'écriture, entre les facteurs de rangs a et b ; `ghost` : arc d'invitation. */
function drawArc(a: number, b: number, ghost = false) {
  equationEl.querySelector('.arc')?.remove()
  const [ea, eb] = [a, b].map((i) => equationEl.querySelector<HTMLElement>(`[data-index="${i}"]`))
  if (!ea || !eb) return
  const box = equationEl.getBoundingClientRect()
  const ra = ea.getBoundingClientRect(), rb = eb.getBoundingClientRect()
  const x1 = ra.left + ra.width / 2 - box.left, x2 = rb.left + rb.width / 2 - box.left
  const y = Math.min(ra.top, rb.top) - box.top + ra.height * 0.12
  const lift = Math.min(ra.height * 0.9, 12 + (x2 - x1) * 0.18)
  const svg = document.createElementNS(SVG, 'svg')
  svg.classList.add('arc')
  if (ghost) svg.classList.add('ghost')
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = `<defs><marker id="arc-head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" /></marker></defs>`
    + `<path pathLength="1" d="M${x1} ${y} C${x1} ${y - lift} ${x2} ${y - lift} ${x2} ${y}" marker-start="url(#arc-head)" marker-end="url(#arc-head)" />`
  equationEl.append(svg)
}

// Invitation à l'échange : à chaque fin de calcul, les facteurs sautillent puis un arc fantôme
// relie le premier au dernier, sans rien échanger.
let hintTimers: number[] = []

function cancelHint() {
  hintTimers.forEach(clearTimeout)
  hintTimers = []
  equationEl.querySelectorAll('.hint, .hint-static').forEach((el) => el.classList.remove('hint', 'hint-static'))
  equationEl.querySelector('.arc.ghost')?.remove()
}

function showHint() {
  cancelHint()
  const later = (ms: number, fn: () => void) => hintTimers.push(window.setTimeout(fn, ms))
  // Après le battement du dernier terme vert.
  later(800, () => {
    const factors = [...equationEl.querySelectorAll<HTMLElement>('.factor')]
    if (factors.length < 2 || !canSwap() || t !== last) return
    if (reducedMotion.matches) {
      factors.forEach((el) => el.classList.add('hint-static'))
      later(2000, cancelHint)
      return
    }
    factors.forEach((el, i) => {
      el.style.setProperty('--hint-delay', `${i * 90}ms`)
      el.classList.add('hint')
    })
    const end = factors.length * 90
    later(end + 150, () => drawArc(0, factors.length - 1, true))
    later(end + 1500, cancelHint)
  })
}

function clearArc() {
  arcBetween = null
  const arc = equationEl.querySelector('.arc')
  if (!arc) return
  arc.classList.add('done')
  setTimeout(() => arc.remove(), 300)
}

function render() {
  // Arrivé sur une autre étape que celle de l'échange : on y repart de l'ordre croissant.
  if (Number.isInteger(t) && t !== orderStage) resetOrder(t)
  paint()
  if (Number.isInteger(t) && target === null && !swap) inviteZoom()
  slider.value = String(t)
  slider.style.setProperty('--progress', `${last ? (t / last) * 100 : 0}%`)
  const stage = Math.round(t)
  prev.disabled = first.disabled = rewind.disabled = t <= 0
  next.disabled = lastButton.disabled = forward.disabled = t >= last
  const key = `${stage}|${orderAt(stage)}`
  if (key === shownKey) {
    updateFactors()
    return
  }
  shownKey = key
  renderEquation(stage, stage !== shownStage)
  shownStage = stage
  explanationEl.replaceChildren(...explanation(f, stage, orderAt(stage)).map((line) => {
    const p = document.createElement('p')
    p.textContent = line
    return p
  }))
  slider.setAttribute('aria-valuetext', `Étape ${stage} sur ${last}`)
  ;[...ticks.children].forEach((el, i) => el.classList.toggle('current', i === stage))
}

function tick(now: number) {
  // L'horodatage d'une image peut précéder le dernier performance.now() : jamais de pas négatif.
  const dt = Math.max(0, Math.min(now - previousTime, 100)) * speed()
  previousTime = now
  frame = 0
  const glowing = renderer.glow !== null && renderer.glow < 1
  if (glowing) {
    renderer.glow = reducedMotion.matches ? 1 : Math.min(1, renderer.glow! + (now - previousTimeRaw) / GLOW_MS)
    paint()
  }
  if (camera) {
    camera.s = reducedMotion.matches ? 1 : Math.min(1, camera.s + Math.max(0, now - previousTimeRaw) / CAMERA_MS)
    const e = 1 - (1 - camera.s) ** 3
    const { from, to } = camera
    renderer.camera = {
      zoom: from.zoom + (to.zoom - from.zoom) * e,
      panX: from.panX + (to.panX - from.panX) * e,
      panY: from.panY + (to.panY - from.panY) * e,
    }
    const done = camera.s === 1 ? camera : null
    if (done) camera = null
    cameraMoved()
    done?.then?.()
  }
  previousTimeRaw = now
  if (swap) {
    swap.s = reducedMotion.matches ? 1 : Math.min(1, swap.s + dt / SWAP_MS)
    if (swap.s === 1) {
      swap = null
      if (pulseAfterSwap) pulseLast()
      clearArc()
    }
    render()
  } else if (target !== null) {
    const step = reducedMotion.matches ? Infinity : (rate * dt) / MOVE_MS
    t = t < target ? Math.min(target, t + step) : Math.max(target, t - step)
    if (t === target) {
      target = null
      pauseLeft = PAUSE_MS
      if (t >= last) setPlaying(false)
    }
    render()
    // Fin d'un calcul (arrivée animée sur la dernière étape) : invitation à échanger.
    if (target === null && t === last && last > 0) showHint()
  } else if (playing) {
    pauseLeft -= dt
    if (pauseLeft <= 0) {
      target = Math.min(last, Math.floor(t) + 1)
      rate = 1
    }
  }
  if (swap || camera || target !== null || playing || (renderer.glow !== null && renderer.glow < 1)) schedule()
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(tick)
}

function wake() {
  if (!frame) previousTime = previousTimeRaw = performance.now()
  schedule()
}

/** Échange les facteurs de rangs a < b, voisins ou non, égaux ou non. */
function startSwap(a: number, b: number) {
  if (!canSwap()) return
  // Zoomé : on revient d'abord à la vue d'ensemble, pour voir tout l'échange.
  if (renderer.zoom > 1) {
    overview(() => startSwap(a, b))
    return
  }
  const reordered = swapped(order, a, b)
  const frames = [layout.orderFrame(t, order), layout.orderFrame(t, reordered)]
  const tl = timeline(frames, frames.map(() => colors[t]))
  pulseAfterSwap = false
  if (t === last && last > 0) {
    greenBlocks(tl, [0, 1])
    const factors = factorsAt(f, t)
    // Le dernier terme change : le vert passe en fondu de l'ancien au nouveau, qui bat à la fin.
    if (b === order.length - 1 && factors[order[a]] !== factors[order[b]]) {
      fadeFrom = order[b]
      pulseAfterSwap = true
    }
  }
  arcBetween = [a, b]
  cancelHint()
  order = reordered
  rebuildSweep()
  swap = { tl, s: 0 }
  render()
  wake()
}

/** Fait battre une fois le dernier terme vert, à la fin d'un échange. */
function pulseLast() {
  const el = equationEl.querySelector<HTMLElement>('.last')
  if (!el) return
  el.classList.remove('fade-in', 'pulse')
  void el.offsetWidth // relance l'animation
  el.classList.add('pulse')
}

/** Toute navigation termine d'abord l'échange en cours : le nouvel ordre est déjà en place. */
function finishSwap() {
  if (swap) clearArc()
  swap = null
}

function setPlaying(on: boolean) {
  playing = on
  const label = on ? 'Pause' : 'Lecture'
  play.dataset.tip = label
  tooltips.refresh(play)
  play.setAttribute('aria-label', label)
  play.classList.toggle('playing', on)
}

/** `fast` : parcourt toutes les étapes jusqu'à la cible dans la durée d'une seule. */
function goTo(stage: number, fast = false) {
  finishSwap()
  setPlaying(false)
  target = Math.max(0, Math.min(last, stage))
  rate = fast ? Math.max(1, Math.abs(target - t)) : 1
  wake()
}

// Pendant une animation, on compte depuis l'étape visée : les clics rapides s'enchaînent.
const goNext = () => goTo(target !== null ? target + 1 : Math.floor(t) + 1)
const goPrev = () => goTo(target !== null ? target - 1 : Math.ceil(t) - 1)
const rewindAll = () => goTo(0, true)
const forwardAll = () => goTo(last, true)

/** Saut direct, sans animation. */
function jumpTo(stage: number) {
  finishSwap()
  setPlaying(false)
  target = null
  t = stage
  render()
}
const goFirst = () => jumpTo(0)
const goLast = () => jumpTo(last)

function togglePlay() {
  if (last === 0) return
  finishSwap()
  if (playing) {
    setPlaying(false)
    target = Math.round(t)
  } else {
    if (t >= last) {
      t = 0
      resetOrder(0)
    }
    target = null
    pauseLeft = t === 0 ? PAUSE_MS / 2 : 0
    setPlaying(true)
    render()
  }
  wake()
}

function load(n: number) {
  f = factorize(n)
  last = f.splits.length
  layout = createLayout(f)
  colors = stageColors(f)
  order = [0]
  orderStage = 0
  rebuildSweep()
  swap = null
  t = 0
  target = null
  shownKey = ''
  shownStage = -1
  setPlaying(false)
  camera = null
  renderer.resetView()
  zoomInvited = false
  hideZoomHint(false)
  cameraMoved()
  // Nombre premier : le champ et le dessin passent au vert, avec une onde depuis le centre.
  input.classList.remove('prime')
  void input.offsetWidth // relance l'animation du halo si le même nombre est revalidé
  input.classList.toggle('prime', isPrimeN())
  renderer.glow = isPrimeN() ? 0 : null
  slider.max = String(last)
  slider.disabled = play.disabled = last === 0
  ticks.replaceChildren(...(last ? [String(n), ...f.splits.map((s) => `÷ ${s.p}`)] : []).map((label, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.style.left = `${(i / last) * 100}%`
    b.setAttribute('aria-label', `Aller à l’étape ${i}`)
    b.addEventListener('click', () => goTo(i))
    return b
  }))
  render()
  if (renderer.glow !== null) wake()
}

function submit() {
  const n = Number(input.value)
  const ok = input.value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= N_MAX
  error.textContent = ok ? '' : `Entrez un entier entre 1 et ${N_MAX}.`
  input.setAttribute('aria-invalid', String(!ok))
  if (ok) load(n)
  return ok
}

// Valider N (Entrée ou bouton) lance directement l'animation.
// Le vert ne vaut que pour le nombre validé : il disparaît dès qu'on modifie le champ.
input.addEventListener('input', () => input.classList.remove('prime'))
form.addEventListener('submit', (e) => {
  e.preventDefault()
  if (submit()) togglePlay()
})
// Flèches du champ N : un clic ajoute ou retire 1, un appui maintenu fait défiler.
for (const button of document.querySelectorAll<HTMLButtonElement>('.stepper button')) {
  let repeat = 0
  const step = () => {
    if (Number(button.dataset.step) > 0) input.stepUp()
    else input.stepDown()
  }
  const stop = () => clearTimeout(repeat)
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault() // garde le focus dans le champ
    step()
    const again = (delay: number) => { repeat = window.setTimeout(() => { step(); again(60) }, delay) }
    again(400)
  })
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(ev, stop)
}

// N au hasard entre 2 et N_MAX, sur une échelle logarithmique pour que les petits N sortent
// aussi souvent que les grands (autant entre 10 et 100 qu'entre 100 et 1000), puis même effet que Démarrer.
random.addEventListener('click', () => {
  input.value = String(Math.min(N_MAX, Math.floor(2 * (N_MAX / 2 + 1) ** Math.random())))
  form.requestSubmit()
})
slider.addEventListener('input', () => {
  finishSwap()
  setPlaying(false)
  target = null
  t = Number(slider.value)
  render()
})
slider.addEventListener('change', () => goTo(Math.round(t)))
// Légende du curseur et texte d'explication : masqués mais pas retirés,
// la place reste réservée et le dessin ne se redimensionne pas.
function applyLegend() {
  for (const el of [ticks, explanationEl]) el.style.visibility = legend.checked ? '' : 'hidden'
  document.body.classList.toggle('with-legend', legend.checked)
}
legend.addEventListener('change', applyLegend)
applyLegend()
prev.addEventListener('click', goPrev)
next.addEventListener('click', goNext)
first.addEventListener('click', goFirst)
lastButton.addEventListener('click', goLast)
rewind.addEventListener('click', rewindAll)
forward.addEventListener('click', forwardAll)
play.addEventListener('click', togglePlay)

// Échap ou un clic hors des facteurs annule le choix en cours.
document.addEventListener('pointerdown', (e) => {
  cancelHint()
  if (selected !== null && !(e.target as Element).closest('.factor')) {
    selected = null
    updateFactors()
  }
})

document.addEventListener('keydown', (e) => {
  cancelHint()
  if (e.key === 'Escape' && selected !== null) {
    selected = null
    updateFactors()
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const el = e.target as HTMLElement
  // Champ N et réglages gardent leurs touches (Espace coche, flèches changent la vitesse).
  if (el === input || (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox'))) return
  if ((e.key === ' ' || e.key === 'Enter') && el instanceof HTMLButtonElement) return
  const actions: Record<string, () => void> = {
    ArrowRight: goNext, ArrowUp: goNext, PageUp: goNext,
    ArrowLeft: goPrev, ArrowDown: goPrev, PageDown: goPrev,
    Home: rewindAll, End: forwardAll, ' ': togglePlay, Enter: togglePlay,
    '+': () => zoomCentre(1.5), '=': () => zoomCentre(1.5), '-': () => zoomCentre(1 / 1.5), '0': () => overview(),
  }
  const action = actions[e.key]
  if (!action) return
  e.preventDefault()
  action()
})

// Loupe : molette (ou pincement du pavé tactile) centrée sur le curseur, pincement à deux doigts,
// glisser pour se déplacer, double-clic ou bouton pour revenir à la vue d'ensemble.
// Elle reste en place quand on change d'étape : le dessin bouge en dessous.
function cameraMoved() {
  const zoomed = renderer.zoom > 1
  resetZoom.disabled = !zoomed
  canvas.classList.toggle('zoomed', zoomed)
  if (zoomed) hideZoomHint()
  paint()
}

/** Mouvement de loupe animé vers `to`, puis `then`. */
function moveCamera(to: Camera, then?: () => void) {
  camera = { from: renderer.camera, to, s: 0, then }
  wake()
}

function zoomCentre(k: number) {
  if (camera) return
  renderer.zoomAt(k, canvas.clientWidth / 2, canvas.clientHeight / 2)
  cameraMoved()
}

/** Retour animé à la vue d'ensemble ; `then` part à l'arrivée, tout de suite si on y est déjà. */
function overview(then?: () => void) {
  if (renderer.zoom === 1) then?.()
  else moveCamera({ zoom: 1, panX: 0, panY: 0 }, then)
}

/** Invitation à zoomer, une fois par N, quand les points de l'étape affichée deviennent trop petits. */
function inviteZoom() {
  if (zoomInvited || renderer.zoom > 1 || renderer.overviewDot(sweep.frames[t]) >= SMALL_DOT) return
  zoomInvited = true
  zoomHint.classList.remove('leaving')
  zoomHint.hidden = false
  clearTimeout(zoomHintTimer)
  zoomHintTimer = window.setTimeout(() => hideZoomHint(), ZOOM_HINT_MS)
}

function hideZoomHint(fade = true) {
  clearTimeout(zoomHintTimer)
  if (zoomHint.hidden) return
  if (!fade || reducedMotion.matches) {
    zoomHint.hidden = true
    return
  }
  zoomHint.classList.add('leaving')
  zoomHintTimer = window.setTimeout(() => { zoomHint.hidden = true }, 400)
}

// Un clic sur l'invitation zoome au centre, en douceur.
zoomHint.addEventListener('click', () => {
  hideZoomHint()
  if (!camera) moveCamera({ zoom: 4, panX: 0, panY: 0 })
})

const local = (e: { clientX: number; clientY: number }) => {
  const r = canvas.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault()
  if (camera) return
  // Le pincement du pavé tactile arrive en molette avec ctrlKey, par petits pas.
  const perUnit = e.ctrlKey ? 0.01 : e.deltaMode === 1 ? 0.05 : 0.002
  const { x, y } = local(e)
  renderer.zoomAt(Math.exp(-e.deltaY * perUnit), x, y)
  cameraMoved()
}, { passive: false })

const pointers = new Map<number, { x: number; y: number }>()
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, local(e))
})
canvas.addEventListener('pointermove', (e) => {
  const before = pointers.get(e.pointerId)
  if (!before) return
  const now = local(e)
  pointers.set(e.pointerId, now)
  // Pendant un mouvement animé, on suit les doigts sans bouger la loupe.
  if (camera) return
  if (pointers.size === 1) renderer.panBy(now.x - before.x, now.y - before.y)
  else if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== e.pointerId)![1]
    const dist = (a: { x: number; y: number }) => Math.hypot(a.x - other.x, a.y - other.y)
    const mid = (a: { x: number; y: number }) => ({ x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 })
    const m0 = mid(before), m1 = mid(now)
    if (dist(before) > 0) renderer.zoomAt(dist(now) / dist(before), m0.x, m0.y)
    renderer.panBy(m1.x - m0.x, m1.y - m0.y)
  }
  cameraMoved()
})
for (const ev of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(ev, (e) => pointers.delete(e.pointerId))
canvas.addEventListener('dblclick', () => overview())
resetZoom.addEventListener('click', () => overview())

// Taille du canevas connue avant le premier dessin : l'invitation à zoomer en dépend.
renderer.resize()
submit()
new ResizeObserver(() => { renderer.resize(); paint() }).observe(canvas)
