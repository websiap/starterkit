// Runs the solver beside the page, so the page keeps answering. It gets one `Order`, tells how far it is a few times a
// second, and ends with the placements. "stop" ends it early with the best so far.
import { compile, placementsOf, type Placement, type School, type Weights } from '../../rules'
import { createSolver, keep, type Progress } from '../../solver'

export type Order = {
  school: School; weights: Weights; seed: number
  /** The most seconds to search. */
  limit: number
  /** The classes to place, null for all; and the draft to start from. */
  classes: number[] | null; base: Placement[]
}
export type News = { progress: Progress; seconds: number; placements: Placement[] | null }

const page = self as unknown as { postMessage(news: News): void; onmessage: ((event: MessageEvent<Order | 'stop'>) => void) | null }
let stopped = false
page.onmessage = ({ data }) => { if (data === 'stop') stopped = true; else void search(data) }

async function search({ school, weights, seed, limit, classes, base }: Order) {
  const began = performance.now(), seconds = () => (performance.now() - began) / 1000
  const model = compile(school), solver = createSolver(model, { seed, weights, ...keep(model, base, classes) })
  let told = -1, settled = false
  while (!stopped && !settled && seconds() < limit) {
    const until = performance.now() + 50
    do { solver.run(10); ({ settled } = solver.progress()) } while (!settled && performance.now() < until)
    if (seconds() - told > 0.25) { told = seconds(); page.postMessage({ progress: solver.progress(), seconds: told, placements: null }) }
    await new Promise(resolve => setTimeout(resolve)) // lets "stop" in
  }
  page.postMessage({ progress: solver.progress(), seconds: seconds(), placements: placementsOf(solver.result()) })
}
