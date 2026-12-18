import { factorsAt, withExponents, type Factorization } from './factorize'

const list = (xs: number[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`

/** Au-delà, la liste est trop longue à lire : on donne la plage, les essais étant des premiers consécutifs. */
const LIST_MAX = 6

const failedText = (failed: number[], q: number) =>
  failed.length === 0 ? ''
  : failed.length === 1 ? `${failed[0]} ne divise pas ${q}.`
  : failed.length > LIST_MAX ? `Aucun nombre premier de ${failed[0]} à ${failed[failed.length - 1]} ne divise ${q}.`
  : `${list(failed)} ne divisent pas ${q}.`

export interface EquationParts {
  /** Facteurs dans l'ordre affiché. */
  factors: number[]
  /** Rang du quotient pas encore décomposé dans `factors`, -1 à la dernière étape. */
  pending: number
  /** Forme réduite par ordre croissant, ex. [[2, 2], [3, 1]], quand elle apporte quelque chose. */
  compact: [number, number][] | null
}

export const isSorted = (order: number[]) => order.every((c, i) => c === i)

/** Écriture dans l'ordre croissant, même si des facteurs égaux ont été échangés. */
const valuesSorted = (values: number[]) => values.every((x, i) => i === 0 || values[i - 1] <= x)

/** Écriture à une étape, ex. 60 = 2 × 2 × 15, facteurs dans l'ordre `order`. */
export function equationParts(f: Factorization, stage: number, order: number[]): EquationParts {
  const final = stage === f.splits.length
  const sorted = factorsAt(f, stage)
  const factors = order.map((c) => sorted[c])
  const powers = withExponents(sorted)
  const useful = !valuesSorted(factors) || (final && powers.some(([, e]) => e > 1))
  return { factors, pending: final ? -1 : order.indexOf(stage), compact: factors.length > 1 && useful ? powers : null }
}

/** Ce qui vient de se passer, puis la conclusion à la dernière étape. */
export function explanation(f: Factorization, stage: number, order: number[]): string[] {
  if (f.n === 1) return ['1 n’a aucun facteur premier.']
  const final = stage === f.splits.length
  if (!isSorted(order)) {
    // Seuls des facteurs égaux ont été échangés : l'écriture n'a pas changé, mais les points si.
    if (valuesSorted(order.map((c) => factorsAt(f, stage)[c])))
      return ['Deux facteurs égaux échangés : même écriture, même dessin, seuls les points ont changé de place.']
    return ['Mêmes facteurs, dans un autre ordre : les points ont changé de bloc en gardant leur couleur, le produit est inchangé.']
  }
  const lines: string[] = []
  if (stage === 0) {
    lines.push(`${f.n} points en un seul bloc.`)
  } else {
    const { p, before, after, failed } = f.splits[stage - 1]
    const target = stage === 1 ? `le bloc de ${before}` : `chaque bloc de ${before}`
    lines.push(`${failedText(failed, before)} ${p} divise ${before} : on partage ${target} en ${p} blocs de ${after}.`.trim())
  }
  if (final) {
    const square = `${f.stop}² = ${f.stop * f.stop} > ${f.rest}`
    lines.push(`${failedText(f.failed, f.rest)} ${square} : inutile de continuer, ${f.rest} est premier.`.trim())
  }
  return lines
}
