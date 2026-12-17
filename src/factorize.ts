/** Un partage : chaque bloc de `before` points devient `p` blocs de `after` points. */
export interface Split {
  p: number
  before: number
  after: number
  /** Nombres premiers testés sans succès juste avant de trouver p. */
  failed: number[]
}

export interface Factorization {
  n: number
  splits: Split[]
  /** Quotient final : premier, ou 1 si n = 1. */
  rest: number
  /** Nombres premiers testés sans succès sur le quotient final. */
  failed: number[]
  /** Premier nombre premier p tel que p² > rest : c'est lui qui arrête l'algorithme. */
  stop: number
}

function nextPrime(p: number): number {
  for (let c = p + 1; ; c++) {
    let prime = true
    for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break }
    if (prime) return c
  }
}

export function factorize(n: number): Factorization {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n doit être un entier ≥ 1')
  const splits: Split[] = []
  let failed: number[] = []
  let q = n
  let p = 2
  while (p * p <= q) {
    if (q % p === 0) {
      // On garde le même p ensuite : c'est ce qui traite les multiplicités.
      splits.push({ p, before: q, after: q / p, failed })
      failed = []
      q /= p
    } else {
      failed.push(p)
      p = nextPrime(p)
    }
  }
  return { n, splits, rest: q, failed, stop: p }
}

/** Facteurs visibles après `stage` partages, dernier quotient compris. */
export function factorsAt(f: Factorization, stage: number): number[] {
  const done = f.splits.slice(0, stage)
  return [...done.map((s) => s.p), done.length ? done[done.length - 1].after : f.n]
}

/** [2, 2, 3] → [[2, 2], [3, 1]] */
export function withExponents(factors: number[]): [number, number][] {
  const out: [number, number][] = []
  for (const p of factors) {
    const last = out[out.length - 1]
    if (last && last[0] === p) last[1]++
    else out.push([p, 1])
  }
  return out
}
