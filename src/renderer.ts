import type { Factorization } from './factorize'
import { digits, type Frame } from './layout'

export type RGB = [number, number, number]

const NEUTRAL: RGB = [203, 210, 224]
/** Vert « premier », le même que --prime dans le CSS. */
export const GREEN: RGB = [98, 217, 143]
const DOT = 0.37
/** Rayon minimal d'un point à l'écran, en pixels : en dessous, il disparaît sur le fond sombre. */
const MIN_DOT = 0.9
const MAX_SCALE = 64
/** Agrandissement maximal de la loupe, au-delà de la vue d'ensemble. */
const MAX_ZOOM = 30

/** OKLCH → sRGB linéaire, sans écrêtage : des valeurs hors de [0, 1] sortent de l'écran. */
function linear(L: number, C: number, hue: number): RGB {
  const h = (hue * Math.PI) / 180
  const a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ]
}

const inGamut = (c: RGB) => c.every((x) => x >= 0 && x <= 1)

/**
 * OKLCH → sRGB : luminosité perçue constante d'une teinte à l'autre. Une couleur trop vive
 * pour l'écran perd de la chroma plutôt que de changer de teinte (un bleu foncé écrêté vire au turquoise).
 */
function oklch(L: number, C: number, hue: number): RGB {
  let c = linear(L, C, hue)
  if (!inGamut(c)) {
    let lo = 0, hi = C
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(linear(L, mid, hue))) lo = mid
      else hi = mid
    }
    c = linear(L, lo, hue)
  }
  const gamma = (x: number) => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
    return Math.round(255 * Math.min(1, Math.max(0, v)))
  }
  return c.map(gamma) as RGB
}

/** Rang d dans un partage en p, ramené de -0,5 (premier) à 0,5 (dernier). */
const spread = (d: number, p: number) => (p === 1 ? 0 : d / (p - 1) - 0.5)

/**
 * Couleur de chaque point à chaque étape, lue sur les trois premiers partages :
 * le premier donne la teinte, le deuxième clair ou foncé, le troisième un léger décalage de teinte.
 * Les partages suivants ne changent plus la couleur : leurs nuances seraient invisibles.
 */
export function stageColors(f: Factorization): RGB[][] {
  const primes = f.splits.map((s) => s.p)
  const sizes = [f.n, ...f.splits.map((s) => s.after)]
  return sizes.map((size, k) => {
    if (k === 0) return Array(f.n).fill(NEUTRAL)
    const radices = primes.slice(0, k)
    const shift = Math.min(50, 180 / primes[0])
    const blocks = Array.from({ length: f.n / size }, (_, b) => {
      const [d0, d1 = 0, d2 = 0] = digits(b, radices)
      const light = k > 1 ? spread(d1, primes[1]) : 0
      const tilt = k > 2 ? spread(d2, primes[2]) : 0
      return oklch(0.77 + 0.2 * light, 0.14, 250 + (360 * d0) / primes[0] + shift * tilt)
    })
    return Array.from({ length: f.n }, (_, i) => blocks[Math.floor(i / size)])
  })
}

/** Suite d'images à parcourir, avec la couleur de chaque point dans chaque image. */
export interface Timeline {
  frames: Frame[]
  colors: RGB[][]
  /** Couleur des cercles : moyenne des points qu'ils entourent. */
  blockColors: RGB[][]
}

export function timeline(frames: Frame[], colors: RGB[][]): Timeline {
  const blockColors = frames.map((fr, k) => {
    const sums = fr.blocks.map(() => [0, 0, 0, 0])
    fr.blockOf.forEach((b, i) => {
      if (b < 0) return
      const c = colors[k][i]
      sums[b][0] += c[0]; sums[b][1] += c[1]; sums[b][2] += c[2]; sums[b][3]++
    })
    return sums.map(([r, g, b, n]) => [r / n, g / n, b / n] as RGB)
  })
  return { frames, colors, blockColors }
}

/** Contour vert pour les cercles des images données : à la fin, chacun contient un nombre premier. */
export function greenBlocks(tl: Timeline, frames: number[]) {
  for (const k of frames) tl.blockColors[k] = tl.blockColors[k].map(() => GREEN)
}

/** Loupe : agrandissement autour du centre du canevas (1 = vue d'ensemble), puis décalage en pixels. */
export interface Camera { zoom: number; panX: number; panY: number }

const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10)
const mix = (a: number, b: number, f: number) => a + (b - a) * f

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private w = 0
  private h = 0
  /**
   * Onde verte d'un nombre premier, de 0 (rien) à 1 (tout vert) ; null si N n'est pas premier.
   * Elle part du centre de chaque bloc et gagne le bord.
   */
  glow: number | null = null
  /** Loupe : agrandissement autour du centre du canevas (1 = vue d'ensemble), puis décalage en pixels. */
  zoom = 1
  private panX = 0
  private panY = 0

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
  }

  resize() {
    const dpr = window.devicePixelRatio || 1
    this.w = this.canvas.clientWidth
    this.h = this.canvas.clientHeight
    this.clampPan()
    this.canvas.width = Math.round(this.w * dpr)
    this.canvas.height = Math.round(this.h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  /** Agrandit de k autour du point (x, y) du canevas, qui reste sous le curseur. */
  zoomAt(k: number, x: number, y: number) {
    const zoom = Math.max(1, Math.min(MAX_ZOOM, this.zoom * k))
    const ratio = zoom / this.zoom
    this.panX = x - this.w / 2 - ratio * (x - this.w / 2 - this.panX)
    this.panY = y - this.h / 2 - ratio * (y - this.h / 2 - this.panY)
    this.zoom = zoom
    this.clampPan()
  }

  panBy(dx: number, dy: number) {
    this.panX += dx
    this.panY += dy
    this.clampPan()
  }

  resetView() {
    this.camera = { zoom: 1, panX: 0, panY: 0 }
  }

  get camera(): Camera {
    return { zoom: this.zoom, panX: this.panX, panY: this.panY }
  }

  set camera(c: Camera) {
    this.zoom = c.zoom
    this.panX = c.panX
    this.panY = c.panY
  }

  /** Rayon d'un point de l'image en vue d'ensemble, en pixels, avant le minimum. */
  overviewDot(s: Frame) {
    return DOT * this.fit(s)
  }

  private fit(s: Frame) {
    return Math.max(0, Math.min(MAX_SCALE, (this.w - 24) / s.bounds.w, (this.h - 24) / s.bounds.h))
  }

  /** Le dessin agrandi couvre toujours le canevas : on ne peut pas le faire sortir du cadre. */
  private clampPan() {
    const mx = ((this.zoom - 1) * this.w) / 2, my = ((this.zoom - 1) * this.h) / 2
    this.panX = Math.max(-mx, Math.min(mx, this.panX))
    this.panY = Math.max(-my, Math.min(my, this.panY))
  }

  /** Vue d'ensemble de l'image, puis loupe par-dessus. */
  private view(s: Frame) {
    const scale = this.fit(s) * this.zoom
    return { scale, x: this.w / 2 + this.panX - s.bounds.cx * scale, y: this.h / 2 + this.panY - s.bounds.cy * scale }
  }

  /** Dessine l'instant t : entier = une image, entre deux = transition. */
  draw(tl: Timeline, t: number) {
    const { ctx } = this
    ctx.clearRect(0, 0, this.w, this.h)
    const k = Math.max(0, Math.min(Math.floor(t), tl.frames.length - 1))
    const next = Math.min(k + 1, tl.frames.length - 1)
    const f = smooth(t - k)
    const A = tl.frames[k], B = tl.frames[next]
    const va = this.view(A), vb = this.view(B)

    this.drawBlocks(A, va, tl.blockColors[k], 1 - 2 * f)
    if (f > 0.5) this.drawBlocks(B, vb, tl.blockColors[next], 2 * f - 1)

    const r = Math.max(MIN_DOT, DOT * mix(va.scale, vb.scale, f))
    const R = A.blockRadius
    for (let i = 0; i < A.points.length; i++) {
      const a = A.points[i], b = B.points[i]
      const ca = tl.colors[k][i], cb = tl.colors[next][i]
      let c: RGB = [mix(ca[0], cb[0], f), mix(ca[1], cb[1], f), mix(ca[2], cb[2], f)]
      if (this.glow !== null) {
        const centre = A.blocks[A.blockOf[i]] ?? { x: 0, y: 0 }
        const d = Math.hypot(a.x - centre.x, a.y - centre.y)
        const local = Math.min(1, Math.max(0, (this.glow * 1.3 * R - d) / (0.3 * R)))
        c = [mix(c[0], GREEN[0], local), mix(c[1], GREEN[1], local), mix(c[2], GREEN[2], local)]
      }
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`
      ctx.beginPath()
      ctx.arc(
        mix(va.x + a.x * va.scale, vb.x + b.x * vb.scale, f),
        mix(va.y + a.y * va.scale, vb.y + b.y * vb.scale, f),
        r, 0, 2 * Math.PI,
      )
      ctx.fill()
    }
  }

  private drawBlocks(s: Frame, v: { scale: number; x: number; y: number }, colors: RGB[], alpha: number) {
    if (alpha <= 0) return
    const { ctx } = this
    ctx.lineWidth = 1
    const glow = this.glow ?? 0
    s.blocks.forEach((b, i) => {
      const c = colors[i].map((x, j) => mix(x, GREEN[j], glow)).join(',')
      ctx.beginPath()
      ctx.arc(v.x + b.x * v.scale, v.y + b.y * v.scale, s.blockRadius * v.scale, 0, 2 * Math.PI)
      ctx.fillStyle = `rgba(${c},${0.08 * alpha})`
      ctx.strokeStyle = `rgba(${c},${0.35 * alpha})`
      ctx.fill()
      ctx.stroke()
    })
  }
}
