import { factorsAt, type Factorization } from './factorize'

export interface Vec { x: number; y: number }

/** Une image : la position de chaque point (même indice d'une image à l'autre) et les blocs entourés. */
export interface Frame {
  points: Vec[]
  blocks: Vec[]
  /** Bloc entourant chaque point, -1 si aucun. */
  blockOf: number[]
  blockRadius: number
  bounds: { cx: number; cy: number; w: number; h: number }
}

/** Un niveau de regroupement : p sous-blocs en polygone, en spirale, ou côte à côte pour 2. */
interface Level { p: number; horizontal: boolean }

const PAD = 0.62
/** À partir de ce nombre de sous-blocs, une spirale remplace le cercle, qui deviendrait immense. */
const SPIRAL_FROM = 48
const GAP = 0.12
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

const polar = (r: number, a: number): Vec => ({ x: r * Math.cos(a), y: r * Math.sin(a) })
const norm = (v: Vec) => Math.hypot(v.x, v.y)

/** Les partages par 2 alternent gauche/droite et haut/bas, pour que 4, 16… restent carrés. */
const isHorizontal = (depth: number) => depth % 2 === 0

/** Un niveau de p sous-blocs ; p peut être un quotient pas encore décomposé. */
const prime = (p: number, depth: number): Level => ({ p, horizontal: isHorizontal(depth) })

/**
 * Plus petite distance entre deux points, par balayage de gauche à droite : on ne compare
 * un point qu'à ceux de la bande déjà vue, plus étroite que le meilleur écart trouvé.
 */
export function closestDistance(pts: Vec[]): number {
  const sorted = [...pts].sort((a, b) => a.x - b.x)
  let best = Infinity
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i]
    for (let j = i - 1; j >= 0 && a.x - sorted[j].x < best; j--)
      best = Math.min(best, Math.hypot(a.x - sorted[j].x, a.y - sorted[j].y))
  }
  return best
}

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

/** Décalages des sous-blocs de chaque niveau, calculés du plus petit bloc au plus grand. */
function arrange(levels: Level[], leafRadius: number): Vec[][] {
  const out: Vec[][] = []
  let hw = leafRadius, hh = leafRadius, rad = leafRadius
  for (let d = levels.length - 1; d >= 0; d--) {
    const l = levels[d]
    if (l.p === 2) {
      const gap = GAP * Math.max(hw, hh)
      if (l.horizontal) {
        const o = hw + gap
        out[d] = [{ x: -o, y: 0 }, { x: o, y: 0 }]
        hw += o
      } else {
        const o = hh + gap
        out[d] = [{ x: 0, y: -o }, { x: 0, y: o }]
        hh += o
      }
      rad = Math.hypot(hw, hh)
    } else if (l.p >= SPIRAL_FROM) {
      const spiral = Array.from({ length: l.p }, (_, i) => polar(Math.sqrt(i + 0.5), i * GOLDEN))
      const scale = (2 * rad * (1 + GAP)) / closestDistance(spiral)
      out[d] = spiral.map((v) => ({ x: v.x * scale, y: v.y * scale }))
      rad += Math.max(...out[d].map(norm))
      hw = hh = rad
    } else {
      const ring = (rad * (1 + GAP)) / Math.sin(Math.PI / l.p)
      out[d] = Array.from({ length: l.p }, (_, i) => polar(ring, -Math.PI / 2 + (2 * Math.PI * i) / l.p))
      rad += ring
      hw = hh = rad
    }
  }
  return out
}

/** Écriture de i en base mixte : [3, 2] avec les bases [2, 5] pour i = 17. */
export function digits(i: number, radices: number[]): number[] {
  const out: number[] = []
  for (let d = radices.length - 1; d >= 0; d--) {
    out[d] = i % radices[d]
    i = Math.floor(i / radices[d])
  }
  return out
}

/**
 * Assemble une image. `index(i)` donne le rang du point i à chaque niveau, puis dans son bloc.
 * Les blocs du dernier niveau sont entourés si `circled`.
 */
function frame(levels: Level[], leaf: Vec[], n: number, index: (i: number) => number[], circled: boolean): Frame {
  const blockRadius = leaf.length > 1 || circled ? Math.max(...leaf.map(norm)) + PAD : 0.5
  const offsets = arrange(levels, blockRadius)
  const ids = new Map<number, number>()
  const points: Vec[] = [], blocks: Vec[] = [], blockOf: number[] = []
  for (let i = 0; i < n; i++) {
    const idx = index(i)
    let x = 0, y = 0, key = 0
    levels.forEach((l, d) => {
      x += offsets[d][idx[d]].x
      y += offsets[d][idx[d]].y
      key = key * l.p + idx[d]
    })
    if (circled) {
      let b = ids.get(key)
      if (b === undefined) {
        b = blocks.length
        ids.set(key, b)
        blocks.push({ x, y })
      }
      blockOf.push(b)
    } else blockOf.push(-1)
    const s = leaf[idx[levels.length]]
    points.push({ x: x + s.x, y: y + s.y })
  }
  const [shapes, r] = circled ? [blocks, blockRadius] : [points, 0.6]
  const xs = shapes.map((v) => v.x), ys = shapes.map((v) => v.y)
  const x0 = Math.min(...xs) - r, x1 = Math.max(...xs) + r
  const y0 = Math.min(...ys) - r, y1 = Math.max(...ys) + r
  return { points, blocks, blockOf, blockRadius, bounds: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 } }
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

export interface Layout {
  /** Une image par étape de l'algorithme, de N points en un bloc jusqu'à la décomposition complète. */
  stages: Frame[]
  /**
   * L'étape `stage`, facteurs pris dans l'ordre `order` (indices dans l'ordre croissant, le dernier
   * étant le quotient restant). Un point garde son identité : ses chiffres dans l'ordre croissant,
   * relus dans le nouvel ordre.
   */
  orderFrame(stage: number, order: number[]): Frame
}

export function createLayout(f: Factorization): Layout {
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

  const stages = slots.map((leaf, k) => {
    const radices = [...primes.slice(0, k), leaf.length]
    return frame(primes.slice(0, k).map(prime), leaf, f.n, (i) => digits(i, radices), true)
  })

  /** Points du dernier bloc quand le facteur `id` est au fond : le quotient garde ses places d'origine. */
  const leafOf = (stage: number, id: number, depth: number) =>
    id === stage ? slots[stage] : blockSlots(factorsAt(f, stage)[id], isHorizontal(depth))

  function orderFrame(stage: number, order: number[]): Frame {
    const factors = factorsAt(f, stage)
    const m = factors.length
    const levels = order.slice(0, m - 1).map((c, d) => prime(factors[c], d))
    return frame(levels, leafOf(stage, order[m - 1], m - 1), f.n, (i) => {
      const g = digits(i, factors)
      return order.map((c) => g[c])
    }, true)
  }

  return { stages, orderFrame }
}

/** Échange les rangs a et b (par défaut, deux voisins). */
export const swapped = (order: number[], a: number, b = a + 1) => {
  const out = [...order]
  ;[out[a], out[b]] = [out[b], out[a]]
  return out
}
