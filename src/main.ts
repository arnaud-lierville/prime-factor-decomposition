import './style.css'
import { factorize, type Factorization } from './factorize'
import { computeStages } from './layout'
import { Renderer } from './renderer'
import { equation, explanation } from './text'

const N_MAX = 2000
const MOVE_MS = 1400
const PAUSE_MS = 1100

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const form = $<HTMLFormElement>('form')
const input = $<HTMLInputElement>('n')
const error = $('error')
const equationEl = $('equation')
const explanationEl = $('explanation')
const slider = $<HTMLInputElement>('slider')
const ticks = $('ticks')
const prev = $<HTMLButtonElement>('prev')
const next = $<HTMLButtonElement>('next')
const play = $<HTMLButtonElement>('play')
const speed = $<HTMLSelectElement>('speed')
const canvas = $<HTMLCanvasElement>('canvas')

const renderer = new Renderer(canvas)
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

let f: Factorization
let last = 0
/** Position du curseur : seule source de vérité de l'affichage. */
let t = 0
let shownStage = -1
let target: number | null = null
let playing = false
let pauseLeft = 0
let frame = 0
let previousTime = 0

function render() {
  renderer.draw(t)
  slider.value = String(t)
  slider.style.setProperty('--progress', `${last ? (t / last) * 100 : 0}%`)
  const stage = Math.round(t)
  prev.disabled = t <= 0
  next.disabled = t >= last
  if (stage === shownStage) return
  shownStage = stage
  equationEl.innerHTML = equation(f, stage)
  explanationEl.replaceChildren(...explanation(f, stage).map((line) => {
    const p = document.createElement('p')
    p.textContent = line
    return p
  }))
  slider.setAttribute('aria-valuetext', `Étape ${stage} sur ${last}`)
  ;[...ticks.children].forEach((el, i) => el.classList.toggle('current', i === stage))
}

function tick(now: number) {
  const dt = Math.min(now - previousTime, 100) * Number(speed.value)
  previousTime = now
  frame = 0
  if (target !== null) {
    const step = reducedMotion.matches ? Infinity : dt / MOVE_MS
    t = t < target ? Math.min(target, t + step) : Math.max(target, t - step)
    if (t === target) {
      target = null
      pauseLeft = PAUSE_MS
      if (t >= last) setPlaying(false)
    }
    render()
  } else if (playing) {
    pauseLeft -= dt
    if (pauseLeft <= 0) target = Math.min(last, Math.floor(t) + 1)
  }
  if (target !== null || playing) schedule()
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(tick)
}

function wake() {
  if (!frame) previousTime = performance.now()
  schedule()
}

function setPlaying(on: boolean) {
  playing = on
  play.textContent = on ? 'Pause' : 'Lecture'
}

function goTo(stage: number) {
  setPlaying(false)
  target = Math.max(0, Math.min(last, stage))
  wake()
}

// Pendant une animation, on compte depuis l'étape visée : les clics rapides s'enchaînent.
const goNext = () => goTo(target !== null ? target + 1 : Math.floor(t) + 1)
const goPrev = () => goTo(target !== null ? target - 1 : Math.ceil(t) - 1)

function togglePlay() {
  if (last === 0) return
  if (playing) {
    setPlaying(false)
    target = Math.round(t)
  } else {
    if (t >= last) t = 0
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
  t = 0
  target = null
  shownStage = -1
  setPlaying(false)
  renderer.setData(f, computeStages(f))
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
}

function submit() {
  const n = Number(input.value)
  const ok = input.value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= N_MAX
  error.textContent = ok ? '' : `Entrez un entier entre 1 et ${N_MAX}.`
  input.setAttribute('aria-invalid', String(!ok))
  if (ok) load(n)
}

form.addEventListener('submit', (e) => { e.preventDefault(); submit() })
slider.addEventListener('input', () => {
  setPlaying(false)
  target = null
  t = Number(slider.value)
  render()
})
slider.addEventListener('change', () => goTo(Math.round(t)))
prev.addEventListener('click', goPrev)
next.addEventListener('click', goNext)
play.addEventListener('click', togglePlay)

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const el = e.target as HTMLElement
  if (el === input || el === speed) return
  if (e.key === ' ' && el instanceof HTMLButtonElement) return
  const actions: Record<string, () => void> = {
    ArrowRight: goNext, ArrowUp: goNext, PageUp: goNext,
    ArrowLeft: goPrev, ArrowDown: goPrev, PageDown: goPrev,
    Home: () => goTo(0), End: () => goTo(last), ' ': togglePlay,
  }
  const action = actions[e.key]
  if (!action) return
  e.preventDefault()
  action()
})

submit()
new ResizeObserver(() => { renderer.resize(); renderer.draw(t) }).observe(canvas)
