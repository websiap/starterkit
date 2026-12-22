import { database } from '@/server/db'
import { parseSettings, type WhoAmI } from '../contract'
import { authed, router } from '../trpc'

export const users = router({
  // Accounts sign in by email, so `username` is the email (ProjectConfig `login`).
  whoami: authed.query(({ ctx: { user } }): WhoAmI => ({
    id: String(user.id), name: user.display_name ?? null, email: user.username, image: user.avatar_url ?? null, localUser: true,
  })),
  settings: authed.query(({ ctx }) => database(ctx.env).keepitSettings(ctx.user.id)),
  updateSettings: authed.input(parseSettings).mutation(async ({ ctx, input }) => { await database(ctx.env).keepitUpdateSettings(ctx.user.id, input) }),
  stats: authed.query(({ ctx }) => database(ctx.env).keepitStats(ctx.user.id)),
})
