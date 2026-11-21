import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as accounts from './accounts'
import type { BankInput, ProfileInput, StaffInput, VerificationAction } from './contract'
import { JOB_KINDS } from './job-kinds'
import * as members from './members'
import * as verification from './verification'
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

    donationsMyVerification: read(({ sql }: RpcContext, userId: number) => verification.myVerification(sql, userId)),
    donationsSaveMyVerification: write(({ storage }: RpcContext, userId: number, details: Record<string, string>) => verification.saveMyDetails(storage, userId, details)),
    donationsAttachVerificationDocument: write(({ storage }: RpcContext, userId: number, slot: string, file: verification.StoredFile) => verification.attachMyDocument(storage, userId, slot, file)),
    donationsSubmitVerification: write(({ storage }: RpcContext, userId: number) => verification.submitMine(storage, userId)),
    donationsListVerifications: read(({ sql }: RpcContext, userId: number, search: string) => verification.listVerifications(sql, userId, search)),
    donationsVerification: read(({ sql }: RpcContext, userId: number, id: number) => verification.verificationDetail(sql, userId, id)),
    donationsDecideVerification: write(({ storage }: RpcContext, userId: number, id: number, action: VerificationAction, reason: string) => verification.decide(storage, userId, id, action, reason)),
    /** Writes: each opening of a document is logged. */
    donationsOpenVerificationDocument: write(({ storage }: RpcContext, userId: number, id: number, slot: string) => verification.openDocument(storage, userId, id, slot)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
