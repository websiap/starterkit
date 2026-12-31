// The decision gate of PLAN.md, in seconds:
//   bun src/features/jadwal/testing/bench.ts [seeds = 10] [limit in seconds = 60] [case, '' for all] [full]
// It stops when every block is placed; with `full` it goes on polishing until the limit.
import { compile, conflicts, type School } from '../rules'
import { createSolver } from '../solver'
import { makeSchool, type Options } from './school'

const seeds = Number(process.argv[2] ?? 10), limit = Number(process.argv[3] ?? 60) * 1000
const usual = { classes: 40, teachers: 80, load: 36, bells: 2, pairs: 6, coTaught: 0.05, labs: 3 } as const
const cases: Record<string, Omit<Options, 'seed'>> = {
  '75%': { ...usual, fill: 0.75, teachers: 70 },
  '90%': { ...usual, fill: 0.9 },
  '75%, busy teachers': { ...usual, fill: 0.75, teachers: 70, busy: 0.7 },
  '90%, busy teachers': { ...usual, fill: 0.9, busy: 0.7 },
  '90%, full teachers': { ...usual, fill: 0.9, busy: 0.85 },
  '100 classes, 90%': { ...usual, classes: 100, teachers: 200, fill: 0.9, busy: 0.5 },
  '100%, busy teachers': { ...usual, fill: 1, busy: 0.7 },
  '90%, rules': { ...usual, fill: 0.9, busy: 0.7, rules: 'kept' },
}
/** Periods taught as a share of those a teacher is free, for the first bell pattern. */
function tightness({ teachers, lessons, times, bells }: School) {
  const shares = teachers.map(({ id }) => {
    const taught = lessons.filter(lesson => lesson.teachers.includes(id)).flatMap(lesson => lesson.blocks).reduce((a, b) => a + b, 0)
    const marks = times.filter(time => time.kind === 'teacher' && time.id === id).flatMap(time => time.marks)
    const free = Object.entries(bells[0].days).flatMap(([day, entries]) => entries.filter(entry => entry.kind === 'lesson' && !marks.some(mark => mark.day === Number(day) && entry.start < mark.end && mark.start < entry.end))).length
    return taught / free
  })
  return `${teachers.length} teachers teach ${Math.round(shares.reduce((a, b) => a + b, 0) / shares.length * 100)}% of their free periods, ${shares.filter(share => share >= 0.8).length} of them 80% or more`
}
for (const [name, options] of Object.entries(cases)) {
  const only = process.argv[4]
  if (only && only !== name) continue
  let complete = 0
  const rows: string[] = []
  for (let seed = 1; seed <= seeds; seed++) {
    const { school, solution } = makeSchool({ ...options, seed })
    const start = performance.now()
    const solver = createSolver(compile(school), { seed })
    let filled = 0
    while (performance.now() - start < limit && !solver.progress().settled) {
      solver.run(200)
      const { placed, total } = solver.progress()
      if (placed === total) { filled ||= performance.now() - start; if (process.argv[5] !== 'full') break }
    }
    const { placed, total, cost, steps } = solver.progress()
    const result = solver.result()
    const wrong = conflicts(result).length
    if (placed === total && !wrong) complete++
    const planned = solution.length
    rows.push(`  seed ${seed}: ${tightness(school)}; ${placed}/${total} blocks (${planned} planned), ${filled ? `complete after ${(filled / 1000).toFixed(2)} s` : 'INCOMPLETE'}, stopped at ${((performance.now() - start) / 1000).toFixed(1)} s, ${steps} steps, cost ${cost} (empty periods: classes ${result.classGaps}, teachers ${result.teacherGaps}; neighbouring days ${result.spread}, uneven ${result.uneven}), ${wrong} conflicts`)
  }
  console.log(`${name}: complete in ${complete} of ${seeds}\n${rows.join('\n')}`)
}
