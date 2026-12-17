// Animated Light/Dark switch: the new theme spreads as a circle from the button that was clicked,
// with stars and a moon on the way to dark, and a sun burst on the way to light.
// Falls back to an instant switch without the View Transitions API or with reduced motion.
import { flushSync } from 'react-dom'
import type { Theme } from './theme'

export interface Origin { x: number; y: number }

/** The centre of the clicked element, where the reveal starts. */
export const originOf = (el: Element | null | undefined): Origin | undefined => {
  if (!el) return undefined
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

type VT = { ready: Promise<void>; finished: Promise<void> }
type DocVT = Document & { startViewTransition?: (cb: () => void) => VT }

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Runs `apply` (which must render the new theme) with the reveal animation when it can. */
export function animateTheme(to: Theme, apply: () => void, origin?: Origin) {
  const doc = document as DocVT
  if (!doc.startViewTransition || reduced()) { apply(); return }

  const x = origin?.x ?? window.innerWidth / 2
  const y = origin?.y ?? window.innerHeight / 2
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

  const root = document.documentElement
  root.classList.add('theme-switching')
  const vt = doc.startViewTransition(() => {
    flushSync(apply)
    celebrate(to, x, y) // inside the new view, so it plays within the reveal
  })
  vt.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 750, easing: 'cubic-bezier(.76,0,.24,1)', pseudoElement: '::view-transition-new(root)' },
    )
  }).catch(() => { /* transition skipped */ })
  vt.finished.finally(() => root.classList.remove('theme-switching'))
}

/** Short-lived decoration: twinkling stars and a moon for dark, a sun burst for light. */
function celebrate(to: Theme, x: number, y: number) {
  const fx = document.createElement('div')
  fx.className = `theme-fx theme-fx-${to}`
  fx.setAttribute('aria-hidden', 'true')
  fx.style.setProperty('--fx-x', `${x}px`)
  fx.style.setProperty('--fx-y', `${y}px`)

  if (to === 'dark') {
    for (let i = 0; i < 70; i++) {
      const s = document.createElement('i')
      s.className = 'star'
      const big = Math.random() < 0.2
      s.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 100}%;`
        + `--s:${big ? 4 + Math.random() * 2.5 : 1.8 + Math.random() * 1.6}px;`
        + `--d:${(Math.random() * 0.7).toFixed(2)}s;--t:${(0.9 + Math.random() * 0.8).toFixed(2)}s`
      if (big) s.classList.add('big')
      fx.appendChild(s)
    }
    const moon = document.createElement('b')
    moon.className = 'moon'
    fx.appendChild(moon)
    for (const [top, delay] of [[12, 0.25], [30, 0.75]] as const) {
      const shoot = document.createElement('i')
      shoot.className = 'shoot'
      shoot.style.cssText = `top:${top + Math.random() * 8}%;--d:${delay}s`
      fx.appendChild(shoot)
    }
  } else {
    const sun = document.createElement('b')
    sun.className = 'sun'
    for (let i = 0; i < 12; i++) {
      const ray = document.createElement('i')
      ray.className = 'ray'
      ray.style.setProperty('--a', `${i * 30}deg`)
      sun.appendChild(ray)
    }
    fx.appendChild(sun)
  }
  document.body.appendChild(fx)
  window.setTimeout(() => fx.remove(), 2200)
}
