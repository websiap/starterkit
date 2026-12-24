import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { SLIDE_MAX_BYTES } from './contract'
import { addDisplaySlide, deleteDisplaySlide, readOutletSlideImage } from './customer-display'
import { inStorage } from './test-helpers'
import { world } from './test-world'

// Cloudflare's SQLite refuses a statement over 100 KB, so a backup that writes one image as one literal cannot be run
// against it again.

const STATEMENT_LIMIT = 100_000
const noSockets = { getWebSockets: () => [] } as unknown as DurableObjectState

describe('promo slides in a backup', () => {
  it('keeps every statement within the limit, and the image whole', async () => {
    const w = await world()
    const image = Uint8Array.from({ length: SLIDE_MAX_BYTES }, (_, i) => i % 251)
    image.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    await inStorage((storage) => {
      const added = addDisplaySlide(storage, noSockets, w.boss.id, w.a, image)
      if ('error' in added) throw new Error(added.error)
      const read = readOutletSlideImage(storage.sql, w.boss.id, w.a, added.slide.id)
      if ('error' in read) throw new Error(read.error)
      expect(read.data.length).toBe(image.length)
      expect(read.data.every((byte, i) => byte === image[i])).toBe(true)

      const dump = [...dumpChunks(storage.sql, { appName: 'x', username: 'x', now: new Date() })].join('')
      expect(Math.max(...dump.split(';\n').map(statement => statement.length))).toBeLessThan(STATEMENT_LIMIT)

      deleteDisplaySlide(storage, noSockets, w.boss.id, w.a, added.slide.id)
      expect(storage.sql.exec('SELECT 1 FROM resto_display_slide_chunks').toArray()).toHaveLength(0)
    })
  })
})
