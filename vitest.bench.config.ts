// Benchmarks that are not part of `bun run test` (F7 S0: the inventory recompute limit). Same Worker and setup as
// vitest.config.ts; only the files differ (set directly: mergeConfig would add to the base's include list).
import base from './vitest.config'

export default { ...base, test: { ...base.test, include: ['src/features/*/**/*.bench.ts'], exclude: [], fileParallelism: false } }
