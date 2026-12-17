import type { Factorization } from './factorize'

export interface Vec { x: number; y: number }

/** Disposition complète à une étape, dans une unité où deux points voisins sont à distance ≈ 1. */
export interface Stage {
  /** Position de chaque point ; un point garde le même indice à toutes les étapes. */
  points: Vec[]
  /** Centre et rayon des blocs courants. */
  blocks: Vec[]
  blockRadius: number
  blockSize: number
  bounds: { cx: number; cy: number; w: number; h: number }
}

const PAD = 0.62
const GAP = 0.12
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

/** Points d'un bloc non partagé : polygone régulier si petit, spirale de tournesol sinon. */
function blockSlots(q: number, horizontal: boolean): Vec[] {
  if (q === 1) return [{ x: 0, y: 0 }]
  if (q <= 7) {
    const r = 0.5 / Math.sin(Math.PI / q)
    const start = q === 2 ? (horizontal ? Math.PI : -Math.PI / 2) : q === 4 ? -0.75 * Math.PI : -Math.PI / 2
    return Array.from({ length: q }, (_, i) => polar(r, start + (2 * Math.PI * i) / q))
  }
  return Array.from({ length: q }, (_, i) => polar(0.6 * Math.sqrt(i + 0.5), i * GOLDEN))
}

const polar = (r: number, a: number): Vec => ({ x: r * Math.cos(a), y: r * Math.sin(a) })

/** Les partages par 2 alternent gauche/droite et haut/bas, pour que 4, 16… restent carrés. */
const isHorizontal = (depth: number) => depth % 2 === 0

/** Décalages des p sous-blocs de chaque niveau, calculés du plus petit bloc au plus grand. */
function levelOffsets(primes: number[], leafRadius: number): Vec[][] {
  const levels: Vec[][] = []
  let hw = leafRadius, hh = leafRadius, rad = leafRadius
  for (let d = primes.length - 1; d >= 0; d--) {
    const p = primes[d]
    let offsets: Vec[]
    if (p === 2) {
      const gap = GAP * Math.max(hw, hh)
      if (isHorizontal(d)) {
        const o = hw + gap
        offsets = [{ x: -o, y: 0 }, { x: o, y: 0 }]
        hw += o
      } else {
        const o = hh + gap
        offsets = [{ x: 0, y: -o }, { x: 0, y: o }]
        hh += o
      }
      rad = Math.hypot(hw, hh)
    } else {
      const ring = (rad * (1 + GAP)) / Math.sin(Math.PI / p)
      offsets = Array.from({ length: p }, (_, i) => polar(ring, -Math.PI / 2 + (2 * Math.PI * i) / p))
      rad += ring
      hw = hh = rad
    }
    levels[d] = offsets
  }
  return levels
}

/** Indices triés par bandes verticales puis par hauteur : associe deux nuages sans trop de croisements. */
function stripOrder(pts: Vec[]): number[] {
  const order = pts.map((_, i) => i).sort((a, b) => pts[a].x - pts[b].x || pts[a].y - pts[b].y)
  const size = Math.ceil(Math.sqrt(pts.length))
  const out: number[] = []
  for (let i = 0; i < order.length; i += size)
    out.push(...order.slice(i, i + size).sort((a, b) => pts[a].y - pts[b].y))
  return out
}

/** Répartit les places d'un bloc en p secteurs tournés vers leur futur sous-bloc. */
function sectors(slots: Vec[], p: number, depth: number): Vec[][] {
  const size = slots.length / p
  const key = p === 2
    ? (v: Vec) => (isHorizontal(depth) ? v.x : v.y)
    : (v: Vec) => {
        const turn = 2 * Math.PI
        const a = Math.atan2(v.y, v.x) + Math.PI / 2 + Math.PI / p
        return ((a % turn) + turn) % turn
      }
  const sorted = [...slots].sort((a, b) => key(a) - key(b))
  return Array.from({ length: p }, (_, c) => sorted.slice(c * size, (c + 1) * size))
}

export function computeStages(f: Factorization): Stage[] {
  const primes = f.splits.map((s) => s.p)
  const last = primes.length
  const sizeAt = (k: number) => (k === 0 ? f.n : f.splits[k - 1].after)

  // Places au sein d'un bloc, de la dernière étape à la première, pour que
  // chaque point parte du côté où il doit aller.
  const slots: Vec[][] = []
  slots[last] = blockSlots(f.rest, isHorizontal(last))
  for (let k = last - 1; k >= 0; k--) {
    const child = slots[k + 1]
    const childOrder = stripOrder(child)
    slots[k] = sectors(blockSlots(sizeAt(k), isHorizontal(k)), primes[k], k).flatMap((chunk) => {
      const placed: Vec[] = []
      stripOrder(chunk).forEach((slot, i) => { placed[childOrder[i]] = chunk[slot] })
      return placed
    })
  }

  return slots.map((leaf, k) => {
    const blockRadius = Math.max(...leaf.map((v) => Math.hypot(v.x, v.y))) + PAD
    let blocks: Vec[] = [{ x: 0, y: 0 }]
    for (const offsets of levelOffsets(primes.slice(0, k), blockRadius))
      blocks = blocks.flatMap((b) => offsets.map((o) => ({ x: b.x + o.x, y: b.y + o.y })))
    const points = blocks.flatMap((b) => leaf.map((v) => ({ x: b.x + v.x, y: b.y + v.y })))

    const xs = blocks.map((b) => b.x), ys = blocks.map((b) => b.y)
    const x0 = Math.min(...xs) - blockRadius, x1 = Math.max(...xs) + blockRadius
    const y0 = Math.min(...ys) - blockRadius, y1 = Math.max(...ys) + blockRadius
    return {
      points, blocks, blockRadius, blockSize: leaf.length,
      bounds: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 },
    }
  })
}
