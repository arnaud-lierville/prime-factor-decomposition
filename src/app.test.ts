import { describe, expect, it } from 'vitest'
import { factorize, factorsAt, withExponents } from './factorize'
import { computeStages } from './layout'
import { equation, explanation } from './text'

const all = Array.from({ length: 2000 }, (_, i) => i + 1)
const isPrime = (n: number) => n > 1 && all.slice(1, n - 1).every((d) => n % d !== 0)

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
  it('donne des facteurs premiers croissants de produit n, pour tout n ≤ 2000', () => {
    for (const n of all.slice(1)) {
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
  it('garde n points et des blocs disjoints à chaque étape, pour tout n ≤ 2000', () => {
    for (const n of all) {
      for (const s of computeStages(factorize(n))) {
        if (s.points.length !== n || s.blocks.length * s.blockSize !== n) throw new Error(`taille, n=${n}`)
        if (!s.points.every((p) => Number.isFinite(p.x + p.y))) throw new Error(`position, n=${n}`)
        for (let i = 0; i < s.blocks.length; i++)
          for (let j = 0; j < i; j++) {
            const a = s.blocks[i], b = s.blocks[j]
            if (Math.hypot(a.x - b.x, a.y - b.y) < 2 * s.blockRadius) throw new Error(`chevauchement, n=${n}`)
          }
      }
    }
  })
})

describe('textes', () => {
  it('écrit les étapes', () => {
    const f = factorize(60)
    expect(equation(f, 2)).toBe('60 = 2 × 2 × <span class="rest">15</span>')
    expect(equation(f, 3)).toBe('60 = 2 × 2 × 3 × 5 = 2<sup>2</sup> × 3 × 5')
  })
  it('signale les divisions qui échouent', () => {
    expect(explanation(factorize(35), 1)[0]).toBe('2 et 3 ne divisent pas 35. 5 divise 35 : on partage le bloc de 35 en 5 blocs de 7.')
  })
})
