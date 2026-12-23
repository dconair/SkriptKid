import gsap from 'gsap'

/**
 * Eine Bewegungssprache für die ganze App: Flächen werden von links aufgedeckt,
 * wie ein Streifen, der ins Board geschoben wird. Kein Einblenden, kein Schweben.
 */
export const EASE = 'power3.out'
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export const reveal = (opts: { delay?: number; children?: string } = {}) => (node: HTMLElement) => {
  if (calm()) return
  const targets = opts.children ? [...node.querySelectorAll(opts.children)] : [node]
  if (!targets.length) return
  const tween = gsap.fromTo(targets, { clipPath: 'inset(0% 100% 0% 0%)' }, {
    clipPath: 'inset(0% 0% 0% 0%)', duration: 0.55, ease: EASE, delay: opts.delay ?? 0, stagger: opts.children ? 0.045 : 0, clearProps: 'clipPath',
  })
  return () => { tween.kill(); gsap.set(targets, { clearProps: 'clipPath' }) }
}

/** Kamerabewegung eines Bildes im Animatic */
export function cameraMove(node: HTMLElement, move: string, seconds: number): gsap.core.Tween | null {
  gsap.killTweensOf(node)
  gsap.set(node, { scale: 1, xPercent: 0, yPercent: 0 })
  if (calm() || move === 'fest') return null
  const pan = { scale: 1.16 }
  const path: Record<string, [gsap.TweenVars, gsap.TweenVars]> = {
    ranfahrt: [{ scale: 1 }, { scale: 1.32 }], rueckfahrt: [{ scale: 1.32 }, { scale: 1 }],
    'schwenk-links': [{ ...pan, xPercent: -7 }, { ...pan, xPercent: 7 }], 'schwenk-rechts': [{ ...pan, xPercent: 7 }, { ...pan, xPercent: -7 }],
    'neigen-hoch': [{ ...pan, yPercent: -7 }, { ...pan, yPercent: 7 }], 'neigen-runter': [{ ...pan, yPercent: 7 }, { ...pan, yPercent: -7 }],
    mitfahrt: [{ ...pan, xPercent: 5 }, { ...pan, xPercent: -5 }],
  }
  if (move === 'handkamera') return gsap.fromTo(node, { scale: 1.06, xPercent: -0.8, yPercent: 0.5 }, { xPercent: 0.8, yPercent: -0.6, duration: 0.55, ease: 'sine.inOut', yoyo: true, repeat: -1 })
  const p = path[move]
  return p ? gsap.fromTo(node, p[0], { ...p[1], duration: seconds, ease: 'none' }) : null
}
