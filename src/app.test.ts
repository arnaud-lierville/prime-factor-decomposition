import { describe, expect, it } from 'vitest'
import { factorize, factorsAt, withExponents } from './factorize'
import { closestDistance, createLayout, digits, swapped, type Frame } from './layout'
import { stageColors } from './renderer'
import { equationParts, explanation } from './text'

const all = Array.from({ length: 5000 }, (_, i) => i + 1)
/**
 * Au-delà de 5000, un échantillon fixe : les cas les plus lourds (puissances de 2, 2 × p avec p premier),
 * des premiers proches de 10000, des nombres très composés et des tirages toujours les mêmes.
 */
const big = (() => {
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const drawn = Array.from({ length: 20 }, () => 5001 + Math.floor(rand() * 5000))
  return [8192, 2 * 4999, 4 * 2477, 2 * 3 * 1663, 9973, 9967, 7560, 9240, 6720, 10000, ...drawn]
})()
const isPrime = (n: number) => {
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false
  return n > 1
}

describe('factorize', () => {
  it('traite les multiplicités', () => {
    expect(factorsAt(factorize(60), 99)).toEqual([2, 2, 3, 5])
    expect(factorsAt(factorize(60), 1)).toEqual([2, 30])
    expect(withExponents([2, 2, 3])).toEqual([[2, 2], [3, 1]])
  })
  it('ne partage ni 1 ni les nombres premiers', () => {
    expect(factorize(1)).toMatchObject({ splits: [], rest: 1 })
    expect(factorize(97)).toMatchObject({ splits: [], rest: 97, failed: [2, 3, 5, 7], stop: 11 })
  })
  it('donne des facteurs premiers croissants de produit n, pour tout n ≤ 10000', () => {
    for (let n = 2; n <= 10000; n++) {
      const factors = factorsAt(factorize(n), 99)
      expect(factors.reduce((a, b) => a * b)).toBe(n)
      expect(factors.every(isPrime)).toBe(true)
      expect(factors).toEqual([...factors].sort((a, b) => a - b))
    }
  })
  it('refuse les entrées invalides', () => {
    for (const n of [0, -3, 2.5, NaN]) expect(() => factorize(n)).toThrow()
  })
})

describe('computeStages', () => {
  it('trouve la même plus petite distance que la comparaison de toutes les paires', () => {
    let seed = 1
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (const size of [2, 3, 10, 100, 500]) {
      const pts = Array.from({ length: size }, () => ({ x: 100 * rand(), y: 100 * rand() }))
      let brute = Infinity
      for (let i = 0; i < size; i++)
        for (let j = 0; j < i; j++) brute = Math.min(brute, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y))
      expect(closestDistance(pts)).toBe(brute)
    }
  })

  it('garde n points et des blocs disjoints à chaque étape, pour tout n ≤ 5000 et au-delà', () => {
    for (const n of [...all, ...big]) {
      for (const s of createLayout(factorize(n)).stages) {
        if (s.points.length !== n || s.blockOf.length !== n || s.blockOf.some((b) => b < 0 || b >= s.blocks.length)) throw new Error(`taille, n=${n}`)
        if (!s.points.every((p) => Number.isFinite(p.x + p.y))) throw new Error(`position, n=${n}`)
        if (closestDistance(s.blocks) < 2 * s.blockRadius) throw new Error(`chevauchement, n=${n}`)
      }
    }
  }, 60_000)
})

describe('ordre des facteurs', () => {
  const identity = (k: number) => Array.from({ length: k + 1 }, (_, i) => i)

  /** Lève une erreur si deux points sont à moins de 0,9 l'un de l'autre. */
  function distinct(fr: Frame, label: string) {
    const pts = fr.points
    for (let i = 0; i < pts.length; i++)
      for (let j = 0; j < i; j++)
        if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 0.9) throw new Error(label)
  }

  /** Tous les ordres atteignables à l'étape k par échanges de deux facteurs quelconques, égaux compris. */
  function explore(n: number, k: number) {
    const f = factorize(n)
    const layout = createLayout(f)
    const seen = new Set<string>()
    const queue = [identity(k)]
    while (queue.length) {
      const order = queue.pop()!
      if (seen.has(String(order))) continue
      seen.add(String(order))
      distinct(layout.orderFrame(k, order), `n=${n} étape ${k} ordre ${order}`)
      for (let a = 0; a < order.length; a++)
        for (let b = a + 1; b < order.length; b++) queue.push(swapped(order, a, b))
    }
    return seen.size
  }

  it('l’ordre croissant redonne chaque étape, pour tout n ≤ 5000 et au-delà', () => {
    for (const n of [...all, ...big]) {
      const layout = createLayout(factorize(n))
      layout.stages.forEach((stage, k) => {
        const b = layout.orderFrame(k, identity(k)).points
        if (!stage.points.every((p, i) => p.x === b[i].x && p.y === b[i].y)) throw new Error(`n=${n} étape ${k}`)
      })
    }
  }, 60_000)

  it('chaque ordre garde les points distincts, à chaque étape', () => {
    // Toutes les permutations des facteurs sont atteintes : (nombre de facteurs)!
    const fact = (m: number): number => (m <= 1 ? 1 : m * fact(m - 1))
    for (const n of [6, 12, 30, 60, 72, 210, 360]) {
      const f = factorize(n)
      for (let k = 1; k <= f.splits.length; k++) expect(explore(n, k)).toBe(fact(k + 1))
    }
  })

  it('un grand facteur à l’extérieur reste compact', () => {
    // 2000 = 2 × 1000 à l'étape 1, et 1994 = 2 × 997 : 1000 ou 997 blocs en spirale.
    expect(explore(2000, 1)).toBe(2)
    expect(explore(1994, 1)).toBe(2)
    expect(swapped([0, 1, 2, 3], 0, 3)).toEqual([3, 1, 2, 0])
    const fr = createLayout(factorize(1994)).orderFrame(1, [1, 0])
    expect(Math.max(fr.bounds.w, fr.bounds.h)).toBeLessThan(150)
  })

  it('6 = 3 × 2 : chaque paire réunit un point de chaque bloc de départ', () => {
    const fr = createLayout(factorize(6)).orderFrame(1, [1, 0])
    for (let b = 0; b < 3; b++) {
      const members = fr.blockOf.flatMap((x, i) => (x === b ? [i] : []))
      expect(members.map((i) => digits(i, [2, 3])[0]).sort()).toEqual([0, 1])
    }
  })
})

describe('textes', () => {
  it('écrit les étapes', () => {
    const f = factorize(60)
    expect(equationParts(f, 2, [0, 1, 2])).toEqual({ factors: [2, 2, 15], pending: 2, compact: null })
    expect(equationParts(f, 2, [0, 2, 1])).toEqual({ factors: [2, 15, 2], pending: 1, compact: [[2, 2], [15, 1]] })
    expect(equationParts(f, 3, [0, 1, 2, 3])).toEqual({ factors: [2, 2, 3, 5], pending: -1, compact: [[2, 2], [3, 1], [5, 1]] })
    expect(equationParts(factorize(6), 1, [1, 0])).toEqual({ factors: [3, 2], pending: -1, compact: [[2, 1], [3, 1]] })
  })
  it('signale les divisions qui échouent', () => {
    expect(explanation(factorize(35), 1, [0, 1])[0]).toBe('2 et 3 ne divisent pas 35. 5 divise 35 : on partage le bloc de 35 en 5 blocs de 7.')
    // Six essais : encore la liste ; au-delà, la plage.
    expect(explanation(factorize(17 * 19), 1, [0, 1])[0]).toBe('2, 3, 5, 7, 11 et 13 ne divisent pas 323. 17 divise 323 : on partage le bloc de 323 en 17 blocs de 19.')
    expect(explanation(factorize(9973), 0, [0])[1]).toBe('Aucun nombre premier de 2 à 97 ne divise 9973. 101² = 10201 > 9973 : inutile de continuer, 9973 est premier.')
  })
  it('explique un ordre modifié en une ligne', () => {
    expect(explanation(factorize(6), 1, [1, 0])).toEqual([
      'Mêmes facteurs, dans un autre ordre : les points ont changé de bloc en gardant leur couleur, le produit est inchangé.',
    ])
    expect(explanation(factorize(60), 3, [0, 1, 2, 3])).toHaveLength(2)
  })
  it('reconnaît un échange de facteurs égaux', () => {
    // 60 = 2 × 2 × 3 × 5 : échanger les deux 2 ne change pas l'écriture.
    expect(explanation(factorize(60), 3, [1, 0, 2, 3])[0]).toMatch(/^Deux facteurs égaux échangés/)
    expect(equationParts(factorize(60), 2, [1, 0, 2]).compact).toBeNull()
    expect(equationParts(factorize(60), 3, [3, 1, 2, 0]).factors).toEqual([5, 2, 3, 2])
  })
})

describe('couleurs', () => {
  const distinct = (n: number, k: number) => new Set(stageColors(factorize(n))[k].map(String)).size

  it('lit les trois premiers partages, pas au-delà', () => {
    // 4096 = 2¹² : 2 teintes, puis clair/foncé, puis un décalage, puis plus rien.
    expect([0, 1, 2, 3, 4, 11].map((k) => distinct(4096, k))).toEqual([1, 2, 4, 8, 8, 8])
    // 60 = 2 × 2 × 3 × 5 : le dernier partage ne colore plus.
    expect([1, 2, 3].map((k) => distinct(60, k))).toEqual([2, 4, 12])
    expect(distinct(97, 0)).toBe(1)
  })

  it('garde une couleur par point qui suit son bloc', () => {
    const f = factorize(360)
    const colors = stageColors(f)
    const sizes = [f.n, ...f.splits.map((s) => s.after)]
    colors.forEach((c, k) => {
      for (let i = 0; i < f.n; i++) expect(c[i]).toEqual(c[i - (i % sizes[k])])
    })
  })
})
