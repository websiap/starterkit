// Niche packs customize labels, lead pipeline statuses, and prompt playbook per Indonesian SMB vertical.
import type { BotTone, LeadStatus } from './contract'

export type NicheId = 'umum' | 'kuliner' | 'klinik' | 'properti' | 'jasa'

export interface NichePack {
  id: NicheId
  label: string
  recordSingular: string
  recordPlural: string
  kpiLabel: string
  statusLabels: Record<LeadStatus, string>
  defaultTone: BotTone
  playbook: string
}

export const NICHE_PACKS: Record<NicheId, NichePack> = {
  umum: {
    id: 'umum',
    label: 'Umum / Toko Online',
    recordSingular: 'Prospek',
    recordPlural: 'Prospek',
    kpiLabel: 'Prospek Tercatat',
    statusLabels: { new: 'Baru', contacted: 'Dihubungi', sold: 'Deal', lost: 'Batal' },
    defaultTone: 'ramah',
    playbook: 'Bantu pelanggan menemukan produk/layanan yang tepat, jawab pertanyaan dengan akurat, dan catat prospek bila ada minat beli.',
  },
  kuliner: {
    id: 'kuliner',
    label: 'Kuliner / Restoran / Kafe',
    recordSingular: 'Reservasi / Pesanan',
    recordPlural: 'Reservasi & Pesanan',
    kpiLabel: 'Reservasi & Pesanan',
    statusLabels: { new: 'Baru', contacted: 'Dikonfirmasi', sold: 'Selesai', lost: 'Batal' },
    defaultTone: 'ramah',
    playbook: 'Bantu pelanggan cek menu, harga, jam buka, dan reservasi meja (tanyakan tanggal, jam, dan jumlah orang lalu catat dengan captureLead).',
  },
  klinik: {
    id: 'klinik',
    label: 'Klinik / Kesehatan / Kecantikan',
    recordSingular: 'Pasien / Booking',
    recordPlural: 'Pasien & Booking',
    kpiLabel: 'Booking Pasien',
    statusLabels: { new: 'Daftar', contacted: 'Terjadwal', sold: 'Hadir', lost: 'Batal' },
    defaultTone: 'profesional',
    playbook: 'Berikan info layanan dan jadwal praktik. Jangan berikan diagnosis medis; arahkan untuk konsultasi dokter dan bantu booking jadwal.',
  },
  properti: {
    id: 'properti',
    label: 'Properti / Agen Rumah',
    recordSingular: 'Calon Pembeli',
    recordPlural: 'Calon Pembeli',
    kpiLabel: 'Calon Pembeli',
    statusLabels: { new: 'Prospek Baru', contacted: 'Survei', sold: 'Closing', lost: 'Tidak Lanjut' },
    defaultTone: 'profesional',
    playbook: 'Kualifikasi calon pembeli/penyewa: tanyakan lokasi incaran, kisaran budget, dan rencana waktu survei, lalu simpan ke captureLead.',
  },
  jasa: {
    id: 'jasa',
    label: 'Jasa / Agensi / Servis',
    recordSingular: 'Permintaan Jasa',
    recordPlural: 'Permintaan Jasa',
    kpiLabel: 'Permintaan Jasa',
    statusLabels: { new: 'Baru', contacted: 'Penawaran', sold: 'Deal', lost: 'Batal' },
    defaultTone: 'profesional',
    playbook: 'Pahami kebutuhan klien, jelaskan paket layanan yang tersedia, dan catat detail permintaan serta kontak melalui captureLead.',
  },
}

export function getNichePack(id: string | undefined): NichePack {
  if (id && id in NICHE_PACKS) return NICHE_PACKS[id as NicheId]
  return NICHE_PACKS.umum
}
