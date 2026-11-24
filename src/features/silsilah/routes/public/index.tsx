import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { ADMIN_HOME } from '@/app.config'
import { PublicLayout } from '@/public/layout'

/** The front door: the tree's title and a way in. Nothing about the family is public. */
export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">POHON KELUARGA</p>
      <h1>{String(c.get('publicSettings')?.['silsilah.title'] ?? 'Silsilah Keluarga')}</h1>
      <p>Silsilah keluarga bersama, lengkap dengan istilah kekerabatan. Masuk dengan akun yang diberikan keluarga.</p>
      <a class="button" href={ADMIN_HOME}>Masuk</a>
    </main>
  </PublicLayout>
)
