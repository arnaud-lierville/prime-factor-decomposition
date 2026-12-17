import { factorsAt, withExponents, type Factorization } from './factorize'

const list = (xs: number[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`

const failedText = (failed: number[], q: number) =>
  failed.length === 0 ? ''
  : failed.length === 1 ? `${failed[0]} ne divise pas ${q}.`
  : `${list(failed)} ne divisent pas ${q}.`

/** Écriture à une étape, ex. « 60 = 2 × 2 × 15 ». Fragments HTML composés uniquement de nombres. */
export function equation(f: Factorization, stage: number): string {
  const factors = factorsAt(f, stage)
  const last = stage === f.splits.length
  if (factors.length === 1) return `${f.n}`
  const product = factors
    .map((x, i) => (i === factors.length - 1 && !last ? `<span class="rest">${x}</span>` : `${x}`))
    .join(' × ')
  const powers = withExponents(factors)
  const compact = last && powers.some(([, e]) => e > 1)
    ? ` = ${powers.map(([p, e]) => (e > 1 ? `${p}<sup>${e}</sup>` : `${p}`)).join(' × ')}`
    : ''
  return `${f.n} = ${product}${compact}`
}

/** Ce qui vient de se passer, puis la conclusion à la dernière étape. */
export function explanation(f: Factorization, stage: number): string[] {
  if (f.n === 1) return ['1 n’a aucun facteur premier.']
  const lines: string[] = []
  if (stage === 0) {
    lines.push(`${f.n} points en un seul bloc.`)
  } else {
    const { p, before, after, failed } = f.splits[stage - 1]
    const target = stage === 1 ? `le bloc de ${before}` : `chaque bloc de ${before}`
    lines.push(`${failedText(failed, before)} ${p} divise ${before} : on partage ${target} en ${p} blocs de ${after}.`.trim())
  }
  if (stage === f.splits.length) {
    const square = `${f.stop}² = ${f.stop * f.stop} > ${f.rest}`
    lines.push(`${failedText(f.failed, f.rest)} ${square} : inutile de continuer, ${f.rest} est premier.`.trim())
  }
  return lines
}
