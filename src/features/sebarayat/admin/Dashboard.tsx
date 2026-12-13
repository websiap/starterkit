/** @jsxImportSource react */
import { PageHeader } from '@/ui/page'

export default function Dashboard() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="SebarAyat"
        description="Kelola ayat pilihan, daftar qari, dan pengaturan editor publik."
      />
      <p className="text-sm text-muted-foreground">
        Editor publik dapat dibuka langsung di halaman utama tanpa login. Menu pengelolaan ayat pilihan dan qari akan ditambahkan pada tahap berikutnya.
      </p>
    </div>
  )
}
