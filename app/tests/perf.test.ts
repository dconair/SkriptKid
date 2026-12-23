import { expect, it } from 'vitest'
import { layoutScript, toLayoutElements } from '../src/core/layout'
import { sampleProject } from '../src/core/sample'

it('bricht ein Skript in Spielfilmlänge schnell genug fürs Tippen um', () => {
  const one = toLayoutElements(sampleProject().elements)
  const els = Array.from({ length: 42 }, () => one).flat()
  expect(layoutScript(els, 'a4').pages).toBeGreaterThan(90)
  const t = performance.now()
  for (let i = 0; i < 10; i++) layoutScript(els, 'a4')
  const ms = (performance.now() - t) / 10
  console.log(`Umbruch: ${ms.toFixed(1)} ms bei ${layoutScript(els, 'a4').pages} Seiten`)
  expect(ms).toBeLessThan(50)
})
