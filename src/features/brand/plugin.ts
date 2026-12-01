import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { IconName, ImageType, LogoKind } from './contract'
import * as brand from './server'

const plugin = definePlugin({
  name: 'brand',
  after: ['settings'],
  migrations: [
    {
      name: 'brand_0001_assets',
      sql: `CREATE TABLE brand_assets (
    name TEXT PRIMARY KEY,
    content_type TEXT NOT NULL,
    bytes BLOB NOT NULL,
    version INTEGER NOT NULL
  );`,
    },
  ],
  rpc: {
    brandSaveLogo: write(({ storage }: RpcContext, actorId: number, kind: LogoKind, type: ImageType, bytes: Uint8Array) => brand.saveLogo(storage, actorId, kind, type, bytes)),
    brandSaveIcon: write(({ storage }: RpcContext, actorId: number, files: Record<IconName, Uint8Array>) => brand.saveIcon(storage, actorId, files)),
    brandRemove: write(({ storage }: RpcContext, actorId: number, part: brand.BrandPart) => brand.removePart(storage, part, actorId)),
    brandSaveOptions: write(({ storage }: RpcContext, actorId: number, input: unknown) => brand.saveOptions(storage, actorId, input)),
    brandFile: read(({ sql }: RpcContext, name: string) => brand.brandFile(sql, name)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
