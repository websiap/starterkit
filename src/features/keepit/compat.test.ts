import { expect, it } from 'vitest'
import compat from '../../../docs/keepit/COMPAT.md?raw'
import { appRouter } from './router'

it('COMPAT.md marks exactly the procedures of the router as done', () => {
  const done = [...compat.matchAll(/^\| `(\w+\.\w+)` \| \w+ \| done \|/gm)].map(([, name]) => name)
  expect(done.sort()).toEqual(Object.keys(appRouter._def.procedures).sort())
})
