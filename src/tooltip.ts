/**
 * Infobulles dessinées, à la place des bulles natives de `title` :
 * tout élément portant data-tip en affiche le texte au survol (après un court délai)
 * ou au focus clavier. Le nom accessible reste porté par aria-label.
 */
const DELAY_MS = 350
const GAP = 8

export function setupTooltips() {
  const tip = document.createElement('div')
  tip.className = 'tooltip'
  tip.setAttribute('aria-hidden', 'true')
  document.body.append(tip)

  let current: HTMLElement | null = null
  let timer = 0

  function show(el: HTMLElement) {
    current = el
    tip.textContent = el.dataset.tip ?? ''
    tip.classList.add('visible')
    const r = el.getBoundingClientRect()
    const t = tip.getBoundingClientRect()
    // Au-dessus dans la moitié basse de l'écran, en dessous sinon ; toujours dans la fenêtre.
    const above = r.top > window.innerHeight / 2
    const top = above ? r.top - t.height - GAP : r.bottom + GAP
    const left = Math.min(Math.max(GAP, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - GAP)
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  }

  function hide() {
    clearTimeout(timer)
    current = null
    tip.classList.remove('visible')
  }

  const target = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>('[data-tip]') ?? null

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return
    const el = target(e)
    if (el === current) return
    hide()
    if (el) timer = window.setTimeout(() => show(el), DELAY_MS)
  })
  document.addEventListener('pointerout', (e) => {
    const el = target(e)
    if (el && !el.contains(e.relatedTarget as Node | null)) hide()
  })
  document.addEventListener('focusin', (e) => {
    const el = target(e)
    if (el?.matches(':focus-visible')) show(el)
  })
  document.addEventListener('focusout', hide)
  document.addEventListener('pointerdown', hide)
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide() })
  window.addEventListener('scroll', hide, true)
  window.addEventListener('resize', hide)

  /** À appeler quand le texte d'un élément change pendant que sa bulle est affichée. */
  return { refresh: (el: HTMLElement) => { if (el === current) show(el) } }
}
