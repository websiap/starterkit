import { database } from '@/server/db'
import { parseNewPrompt, parsePromptId, parsePromptUpdate } from '../contract'
import { authed, ok, router } from '../trpc'

export const prompts = router({
  list: authed.query(({ ctx }) => database(ctx.env).keepitPrompts(ctx.user.id)),
  create: authed.input(parseNewPrompt).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitCreatePrompt(ctx.user.id, input))),
  update: authed.input(parsePromptUpdate).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitUpdatePrompt(ctx.user.id, input))),
  delete: authed.input(parsePromptId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitDeletePrompt(ctx.user.id, input.promptId)) }),
})
