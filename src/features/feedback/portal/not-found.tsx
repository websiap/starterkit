import { portalPath } from './format'

export const NotFoundBody = ({ slug }: { slug: string }) => <div class="py-10">
  <h1 class="text-2xl font-bold">Halaman tidak ditemukan</h1>
  <p class="mt-2 text-muted-foreground">Masukan atau papan ini tidak ada, atau sudah dipindahkan.</p>
  <a href={portalPath(slug)} class="mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Ke daftar masukan</a>
</div>
