import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as accounts from './accounts'
import type { BankInput, ProfileInput, StaffInput } from './contract'
import { JOB_KINDS } from './job-kinds'
import * as members from './members'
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

    /** The public signup form (`donations.signupOpen`): account, party and session in one transaction. */
    donationsSignup: write(({ storage, env }: RpcContext, input: unknown, clientKey: string) => accounts.signup(storage, env.AUTH_PEPPER, input, clientKey)),
    donationsMyProfile: read(({ sql }: RpcContext, userId: number) => accounts.myProfile(sql, userId)),
    donationsSaveMyProfile: write(({ storage }: RpcContext, userId: number, input: ProfileInput) => accounts.saveMyProfile(storage, userId, input)),
    donationsSaveMyBank: write(({ storage, env }: RpcContext, userId: number, input: BankInput) => accounts.saveMyBank(storage, env.AUTH_PEPPER, userId, input)),
    donationsMyRoles: read(({ sql }: RpcContext, userId: number) => accounts.myRoles(sql, userId)),

    donationsListMembers: read(({ sql }: RpcContext, userId: number, search: string) => members.listMembers(sql, userId, search)),
    donationsSetStaff: write(({ storage }: RpcContext, userId: number, targetId: number, input: StaffInput) => members.setStaff(storage, userId, targetId, input)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
