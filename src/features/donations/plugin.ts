import { definePlugin, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { JOB_KINDS } from './job-kinds'
import { fenceOf, rearmJobs, runJobs, setDispatchPaused } from './jobs'
import { migrations } from './schema'

// Fundraising (docs/donations/SPEC.md, DESIGN.md): campaigns, donations, payments, fundraisers and payouts. Serves
// `/` (the public campaign listing), `/app` and `/admin` in place of the disabled `home` plugin. Migrations are named
// `donations_*`, RPC methods start with `donations`, tables with `donations_`.
const plugin = definePlugin({
  name: 'donations',
  after: ['auth', 'settings'],
  migrations,
  // The durable job core (jobs.ts): takes the lock per step.
  alarm: (ctx) => runJobs(ctx, JOB_KINDS),
  rpc: {
    /** Pauses or resumes external and destructive jobs (the operational backup runbook, phase 10). */
    donationsSetDispatchPaused: write(({ storage, env }: RpcContext, paused: boolean, userId: number | null) => setDispatchPaused(storage, env, paused, userId)),
    /** Points the alarm at due work again: after a restore, or after the effects flag changed. */
    donationsRearmJobs: write(({ storage, env, sql }: RpcContext) => rearmJobs(storage, fenceOf(sql, env))),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
