import { definePlugin, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import type { PostChange, PostsQuery } from './contract'
import * as posts from './server'

// Posts and pages of the WordPress sites (SPEC section 14). No table: they are read from the site while the tab is open.
const plugin = definePlugin({
  name: 'siteposts',
  after: ['sites', 'sitebackup'],
  rpc: {
    sitepostsList: steps((ctx: RpcContext, actor: Actor, id: number, query: PostsQuery) => posts.listPosts(ctx, actor, id, query)),
    sitepostsCategories: steps((ctx: RpcContext, actor: Actor, id: number, search: string) => posts.listCategories(ctx, actor, id, search)),
    sitepostsChange: steps((ctx: RpcContext, actor: Actor, id: number, change: PostChange) => posts.changePosts(ctx, actor, id, change)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
