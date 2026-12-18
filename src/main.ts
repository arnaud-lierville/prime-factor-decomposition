import './style.css'
import { factorize, type Factorization } from './factorize'
import { createLayout, swapped, type Layout } from './layout'
import { Renderer, greenBlocks, stageColors, timeline, type RGB, type Timeline } from './renderer'
import { equationParts, explanation, isSorted } from './text'
import { setupTooltips } from './tooltip'

const N_MAX = 2000
const MOVE_MS = 1400
const PAUSE_MS = 1100
/** Durée d'un échange de facteurs : chaque point va droit à sa nouvelle place. */
const SWAP_MS = 1100
/** Durée de l'onde verte d'un nombre premier. */
const GLOW_MS = 900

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
let target: number | null = null
/** Vitesse du déplacement vers target, en étapes par durée MOVE_MS : plus grande pour Début et Fin. */
let rate = 1
let playing = false
let pauseLeft = 0
let frame = 0
let previousTime = 0
/** Horloge de l'onde verte, indépendante du réglage de vitesse. */
let previousTimeRaw = 0

/** On échange à l'arrêt, sur une étape exacte. */
const canSwap = () => !swap && !playing && target === null && Number.isInteger(t)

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
  const focused = (document.activeElement as HTMLElement | null)?.dataset.swap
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
      if (i > 0) {
        const [a, b] = [factors[i - 1], x]
        if (a !== b) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'swap'
          button.textContent = '×'
          button.dataset.swap = String(i - 1)
          button.dataset.tip = `Échanger ${a} et ${b}`
          button.setAttribute('aria-label', button.dataset.tip)
          button.addEventListener('click', () => startSwap(i - 1))
          nodes.push(' ', button, ' ')
        } else nodes.push(' × ')
      }
      // À la fin, le dernier terme a un statut à part : c'est ce que contient chaque petit cercle,
      // et il est premier. Le vert suit cette position quand on échange les facteurs.
      const id = orderAt(stage)[i]
      if (final && i === factors.length - 1) {
        const span = primeSpan(String(x), arrived)
        span.classList.add('last')
        if (fadeFrom !== null) span.classList.add('fade-in')
        nodes.push(span)
      } else if (final && id === fadeFrom) {
        const span = document.createElement('span')
        span.textContent = String(x)
        span.className = 'fade-out'
        nodes.push(span)
      } else {
        const span = document.createElement('span')
        span.textContent = String(x)
        if (i === pending) span.className = 'rest'
        nodes.push(span)
      }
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
  if (focused) equationEl.querySelector<HTMLElement>(`[data-swap="${focused}"]`)?.focus()
}

function render() {
  // Arrivé sur une autre étape que celle de l'échange : on y repart de l'ordre croissant.
  if (Number.isInteger(t) && t !== orderStage) resetOrder(t)
  paint()
  slider.value = String(t)
  slider.style.setProperty('--progress', `${last ? (t / last) * 100 : 0}%`)
  const stage = Math.round(t)
  prev.disabled = first.disabled = rewind.disabled = t <= 0
  next.disabled = lastButton.disabled = forward.disabled = t >= last
  const disabled = String(!canSwap())
  equationEl.querySelectorAll('.swap').forEach((b) => b.setAttribute('aria-disabled', disabled))
  const key = `${stage}|${orderAt(stage)}`
  if (key === shownKey) return
  shownKey = key
  renderEquation(stage, stage !== shownStage)
  shownStage = stage
  equationEl.querySelectorAll('.swap').forEach((b) => b.setAttribute('aria-disabled', disabled))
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
  previousTimeRaw = now
  if (swap) {
    swap.s = reducedMotion.matches ? 1 : Math.min(1, swap.s + dt / SWAP_MS)
    if (swap.s === 1) {
      swap = null
      pulseLast()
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
  } else if (playing) {
    pauseLeft -= dt
    if (pauseLeft <= 0) {
      target = Math.min(last, Math.floor(t) + 1)
      rate = 1
    }
  }
  if (swap || target !== null || playing || (renderer.glow !== null && renderer.glow < 1)) schedule()
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(tick)
}

function wake() {
  if (!frame) previousTime = previousTimeRaw = performance.now()
  schedule()
}

function startSwap(a: number) {
  if (!canSwap()) return
  const reordered = swapped(order, a)
  const frames = [layout.orderFrame(t, order), layout.orderFrame(t, reordered)]
  const tl = timeline(frames, frames.map(() => colors[t]))
  if (t === last && last > 0) {
    greenBlocks(tl, [0, 1])
    fadeFrom = order[order.length - 1]
  }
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

// N au hasard entre 2 et N_MAX, puis même effet que Démarrer.
random.addEventListener('click', () => {
  input.value = String(2 + Math.floor(Math.random() * (N_MAX - 1)))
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

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const el = e.target as HTMLElement
  // Champ N et réglages gardent leurs touches (Espace coche, flèches changent la vitesse).
  if (el === input || (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox'))) return
  if ((e.key === ' ' || e.key === 'Enter') && el instanceof HTMLButtonElement) return
  const actions: Record<string, () => void> = {
    ArrowRight: goNext, ArrowUp: goNext, PageUp: goNext,
    ArrowLeft: goPrev, ArrowDown: goPrev, PageDown: goPrev,
    Home: rewindAll, End: forwardAll, ' ': togglePlay, Enter: togglePlay,
  }
  const action = actions[e.key]
  if (!action) return
  e.preventDefault()
  action()
})

submit()
new ResizeObserver(() => { renderer.resize(); paint() }).observe(canvas)
