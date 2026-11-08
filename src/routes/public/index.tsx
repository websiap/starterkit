import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { APP_NAME } from '@/app.config'
import { PublicLayout } from '@/public/layout'

export const GET: Handler<Env> = (c) => c.render(
  <PublicLayout>
    <main class="hero">
      <p class="eyebrow">ABSENSI KARYAWAN</p>
      <h1>{APP_NAME}</h1>
      <p>Catat kehadiran dengan lokasi dan foto selfie. Karyawan absen dari ponsel; admin mengelola shift, lokasi, izin, dan laporan.</p>
      <a class="button" href="/app">Masuk</a>
    </main>
  </PublicLayout>
)
