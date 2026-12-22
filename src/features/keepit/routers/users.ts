import { database } from '@/server/db'
import { deleteUserFiles } from '../assets'
import { parseDeleteAccount, parseSettings, type WhoAmI } from '../contract'
import { authed, ok, router } from '../trpc'

export const users = router({
  // Accounts sign in by email, so `username` is the email (ProjectConfig `login`).
  whoami: authed.query(({ ctx: { user } }): WhoAmI => ({
    id: String(user.id), name: user.display_name ?? null, email: user.username, image: user.avatar_url ?? null, localUser: true,
  })),
  settings: authed.query(({ ctx }) => database(ctx.env).keepitSettings(ctx.user.id)),
  updateSettings: authed.input(parseSettings).mutation(async ({ ctx, input }) => { await database(ctx.env).keepitUpdateSettings(ctx.user.id, input) }),
  deleteAccount: authed.input(parseDeleteAccount).mutation(async ({ ctx, input }) => {
    ok(await database(ctx.env).keepitDeleteAccount(ctx.user.id, input.password, ctx.clientKey))
    // The account is gone either way, and each of its files is queued for deletion too (jobs.ts).
    await deleteUserFiles(ctx.env.FILES, ctx.user.id).catch((error: unknown) => console.error('Deleting files failed', error))
  }),
  stats: authed.query(({ ctx }) => database(ctx.env).keepitStats(ctx.user.id)),
})
