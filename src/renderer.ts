import type { Factorization } from './factorize'
import type { Stage } from './layout'

type RGB = [number, number, number]

const NEUTRAL: RGB = [203, 210, 224]
const DOT = 0.37
const MAX_SCALE = 64

/** OKLCH → sRGB : luminosité perçue constante d'une teinte à l'autre. */
function oklch(L: number, C: number, hue: number): RGB {
  const h = (hue * Math.PI) / 180
  const a = C * Math.cos(h), b = C * Math.sin(h)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const gamma = (x: number) => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
    return Math.round(255 * Math.min(1, Math.max(0, v)))
  }
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ]
}

/** Une teinte par bloc du premier partage, puis des nuances dans cette teinte. */
function blockColors(f: Factorization, stages: Stage[]): RGB[][] {
  return stages.map((stage, k) => {
    if (k === 0) return [NEUTRAL]
    const p = f.splits[0].p
    const inner = stage.blocks.length / p
    const spread = Math.min(70, (360 / p) * 0.7)
    return stage.blocks.map((_, i) => {
      const u = ((i % inner) + 0.5) / inner - 0.5
      return oklch(0.77 + 0.1 * u, 0.14, 250 + (360 * Math.floor(i / inner)) / p + spread * u)
    })
  })
}

const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10)
const mix = (a: number, b: number, f: number) => a + (b - a) * f

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private stages: Stage[] = []
  private colors: RGB[][] = []
  private w = 0
  private h = 0

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
  }

  setData(f: Factorization, stages: Stage[]) {
    this.stages = stages
    this.colors = blockColors(f, stages)
  }

  resize() {
    const dpr = window.devicePixelRatio || 1
    this.w = this.canvas.clientWidth
    this.h = this.canvas.clientHeight
    this.canvas.width = Math.round(this.w * dpr)
    this.canvas.height = Math.round(this.h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  private view(s: Stage) {
    const scale = Math.max(0, Math.min(MAX_SCALE, (this.w - 24) / s.bounds.w, (this.h - 24) / s.bounds.h))
    return { scale, x: this.w / 2 - s.bounds.cx * scale, y: this.h / 2 - s.bounds.cy * scale }
  }

  /** Dessine l'état à l'instant t : entier = étape, entre deux = transition. */
  draw(t: number) {
    const { ctx } = this
    ctx.clearRect(0, 0, this.w, this.h)
    const k = Math.min(Math.floor(t), this.stages.length - 1)
    const next = Math.min(k + 1, this.stages.length - 1)
    const f = smooth(t - k)
    const A = this.stages[k], B = this.stages[next]
    const va = this.view(A), vb = this.view(B)

    this.drawBlocks(A, va, this.colors[k], 1 - 2 * f)
    if (f > 0.5) this.drawBlocks(B, vb, this.colors[next], 2 * f - 1)

    const r = DOT * mix(va.scale, vb.scale, f)
    for (let i = 0; i < A.points.length; i++) {
      const a = A.points[i], b = B.points[i]
      const ca = this.colors[k][Math.floor(i / A.blockSize)]
      const cb = this.colors[next][Math.floor(i / B.blockSize)]
      ctx.fillStyle = `rgb(${mix(ca[0], cb[0], f)},${mix(ca[1], cb[1], f)},${mix(ca[2], cb[2], f)})`
      ctx.beginPath()
      ctx.arc(
        mix(va.x + a.x * va.scale, vb.x + b.x * vb.scale, f),
        mix(va.y + a.y * va.scale, vb.y + b.y * vb.scale, f),
        r, 0, 2 * Math.PI,
      )
      ctx.fill()
    }
  }

  private drawBlocks(s: Stage, v: { scale: number; x: number; y: number }, colors: RGB[], alpha: number) {
    if (alpha <= 0) return
    const { ctx } = this
    ctx.lineWidth = 1
    s.blocks.forEach((b, i) => {
      const c = colors[i].join(',')
      ctx.beginPath()
      ctx.arc(v.x + b.x * v.scale, v.y + b.y * v.scale, s.blockRadius * v.scale, 0, 2 * Math.PI)
      ctx.fillStyle = `rgba(${c},${0.08 * alpha})`
      ctx.strokeStyle = `rgba(${c},${0.35 * alpha})`
      ctx.fill()
      ctx.stroke()
    })
  }
}
