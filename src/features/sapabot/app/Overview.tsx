/** @jsxImportSource react */
import { PageHeader } from '@/ui/page'

export default function Overview() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan"
        description="Asisten AI customer service dan penjualan multikanal siap melayani pelanggan 24/7."
      />
      <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
        SapaBot siap dikonfigurasi. Langkah berikutnya: atur penyedia AI, basis pengetahuan, dan koneksi kanal
        (Telegram, WhatsApp Cloud API, atau GOWA).
      </div>
    </div>
  )
}
