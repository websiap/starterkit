import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { CuratedInput, HitKind, ReciterInput } from './contract'
import * as sebarayat from './server'

const plugin = definePlugin({
  name: 'sebarayat',
  after: ['auth'],
  migrations: [
    {
      name: 'sebarayat_0001_init',
      sql: `CREATE TABLE sebarayat_curated (
    id TEXT PRIMARY KEY,
    surah INTEGER NOT NULL CHECK(surah BETWEEN 1 AND 114),
    from_ayah INTEGER NOT NULL CHECK(from_ayah >= 1),
    to_ayah INTEGER NOT NULL CHECK(to_ayah >= from_ayah),
    theme TEXT NOT NULL CHECK(theme IN ('doa', 'sabar', 'harapan', 'syukur', 'tawakal', 'akhlak', 'ibadah')),
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX sebarayat_curated_theme ON sebarayat_curated(active, theme, sort_order);

  CREATE TABLE sebarayat_reciters (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    audio_base_url TEXT NOT NULL,
    quran_com_id INTEGER,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
  );

  CREATE TABLE sebarayat_hits (
    day TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('page', 'image_export', 'video_export')),
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, kind)
  );`,
    },
  ],
  rowlessTables: ['sebarayat_hits'],
  rpc: {
    sebarayatSummary: read(({ sql }: RpcContext) => sebarayat.summary(sql)),
    sebarayatListCurated: read(({ sql }: RpcContext, onlyActive?: boolean) => sebarayat.listCurated(sql, onlyActive)),
    sebarayatSaveCurated: write(({ sql }: RpcContext, input: CuratedInput, id?: string) => sebarayat.saveCurated(sql, input, id)),
    sebarayatDeleteCurated: write(({ sql }: RpcContext, id: string) => sebarayat.deleteCurated(sql, id)),
    sebarayatSeedCurated: write(({ sql }: RpcContext) => sebarayat.seedCurated(sql)),
    sebarayatListReciters: read(({ sql }: RpcContext, onlyActive?: boolean) => sebarayat.listReciters(sql, onlyActive)),
    sebarayatSaveReciter: write(({ sql }: RpcContext, input: ReciterInput, id?: string) => sebarayat.saveReciter(sql, input, id)),
    sebarayatDeleteReciter: write(({ sql }: RpcContext, id: string) => sebarayat.deleteReciter(sql, id)),
    sebarayatSeedReciters: write(({ sql }: RpcContext) => sebarayat.seedReciters(sql)),
    sebarayatRecordHit: write(({ sql }: RpcContext, kind: HitKind, day?: string) => sebarayat.recordHit(sql, kind, day)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
