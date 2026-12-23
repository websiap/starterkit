// Ready-made auto replies per niche pack (SPEC 7.8): one menu and the replies it opens. Added switched off, with
// `[LENGKAPI DI SINI]` where the business has to fill something in.
import { DEFAULT_HUMAN_TEXT, PLACEHOLDER_MARKER as GAP, type AutoReplyInput } from './auto/contract'
import type { NicheId } from './niches'

/** A reply that the menu opens under `label`, which is its name as well. */
interface ExampleReply {
  label: string
  keywords: string[]
  body: string
}

export interface NicheExample {
  /** The text above the options. The last option is always "Hubungi tim". */
  menu: string
  replies: ExampleReply[]
}

export const NICHE_EXAMPLES: Record<NicheId, NicheExample> = {
  umum: {
    menu: `Halo, selamat datang di ${GAP}! Ada yang bisa kami bantu?`,
    replies: [
      {
        label: 'Produk & harga', keywords: ['harga', 'daftar harga', 'katalog'],
        body: `Produk kami yang paling dicari:\n- ${GAP}: nama produk, Rp...\n- ${GAP}: nama produk, Rp...\n\nCari produk lain? Tulis saja namanya di sini.`,
      },
      {
        label: 'Cara pesan', keywords: ['cara pesan', 'cara order', 'cara beli'],
        body: `Cara pesan:\n1. Kirim nama produk dan jumlahnya di sini.\n2. Kirim nama dan alamat lengkap penerima.\n3. Bayar ke ${GAP}: nama bank, nomor rekening, atas nama.\n4. Kirim bukti pembayaran, lalu pesanan kami proses.`,
      },
      {
        label: 'Pengiriman', keywords: ['ongkir', 'pengiriman', 'kirim ke mana'],
        body: `Pesanan dikirim dari ${GAP}: nama kota, dengan kurir ${GAP}.\n\nPesanan sebelum pukul ${GAP} dikirim di hari yang sama. Ongkir dihitung dari alamat tujuan.`,
      },
    ],
  },
  kuliner: {
    menu: `Halo, selamat datang di ${GAP}! Mau pesan atau tanya apa hari ini?`,
    replies: [
      {
        label: 'Menu & harga', keywords: ['harga', 'daftar menu', 'menu makanan'],
        body: `Menu favorit kami:\n- ${GAP}: nama menu, Rp...\n- ${GAP}: nama menu, Rp...\n\nMenu lengkap: ${GAP}`,
      },
      {
        label: 'Jam buka & lokasi', keywords: ['jam buka', 'buka jam', 'alamat', 'lokasi'],
        body: `Kami buka ${GAP}: hari dan jam.\n\nAlamat: ${GAP}\nPeta: ${GAP}`,
      },
      {
        label: 'Reservasi meja', keywords: ['reservasi', 'booking meja', 'pesan meja'],
        body: `Untuk reservasi, kirim di sini:\n1. Nama\n2. Tanggal dan jam\n3. Jumlah orang\n\nMeja kami simpan selama ${GAP} menit dari jam reservasi. Tim kami akan mengabari begitu meja tersedia.`,
      },
    ],
  },
  klinik: {
    menu: `Halo, terima kasih sudah menghubungi ${GAP}. Ada yang bisa kami bantu?`,
    replies: [
      {
        label: 'Layanan & biaya', keywords: ['biaya', 'harga', 'layanan'],
        body: `Layanan kami:\n- ${GAP}: nama layanan, mulai Rp...\n- ${GAP}: nama layanan, mulai Rp...\n\nBiaya akhir mengikuti hasil pemeriksaan.`,
      },
      {
        label: 'Jadwal praktik', keywords: ['jadwal', 'jam praktik', 'jam buka'],
        body: `Jadwal praktik:\n- ${GAP}: nama dokter, hari dan jam\n- ${GAP}: nama dokter, hari dan jam\n\nAlamat: ${GAP}`,
      },
      {
        label: 'Buat janji', keywords: ['buat janji', 'booking', 'daftar periksa'],
        body: `Untuk membuat janji, kirim di sini:\n1. Nama pasien\n2. Layanan atau dokter yang dituju\n3. Tanggal dan jam yang diinginkan\n\nTim kami mengonfirmasi jadwalnya pada ${GAP}: jam kerja. Mohon datang 15 menit lebih awal.`,
      },
    ],
  },
  properti: {
    menu: `Halo, terima kasih sudah menghubungi ${GAP}. Informasi apa yang Anda cari?`,
    replies: [
      {
        label: 'Unit tersedia', keywords: ['unit', 'tipe rumah', 'masih tersedia'],
        body: `Unit yang tersedia:\n- ${GAP}: tipe, luas tanah dan bangunan, lokasi\n- ${GAP}: tipe, luas tanah dan bangunan, lokasi\n\nBrosur: ${GAP}`,
      },
      {
        label: 'Harga & cicilan', keywords: ['harga', 'cicilan', 'kpr', 'dp'],
        body: `Harga mulai Rp${GAP}, dengan uang muka mulai ${GAP}.\n\nKPR tersedia lewat bank ${GAP}. Untuk simulasi cicilan, kirim tipe unit, uang muka, dan lama cicilan yang Anda inginkan.`,
      },
      {
        label: 'Jadwal survei', keywords: ['survei', 'survey', 'lihat lokasi'],
        body: `Survei lokasi bisa dilakukan pada ${GAP}: hari dan jam.\n\nKirim nama, unit yang diminati, serta tanggal dan jam yang Anda inginkan. Tim kami akan mengonfirmasi.\n\nLokasi: ${GAP}`,
      },
    ],
  },
  jasa: {
    menu: `Halo, terima kasih sudah menghubungi ${GAP}. Apa yang bisa kami kerjakan untuk Anda?`,
    replies: [
      {
        label: 'Layanan & biaya', keywords: ['biaya', 'harga', 'layanan', 'paket'],
        body: `Layanan kami:\n- ${GAP}: nama layanan, mulai Rp...\n- ${GAP}: nama layanan, mulai Rp...\n\nBiaya akhir mengikuti kebutuhan pekerjaan.`,
      },
      {
        label: 'Area & jam kerja', keywords: ['area', 'jam kerja', 'jam buka'],
        body: `Kami melayani wilayah ${GAP}.\n\nJam kerja: ${GAP}: hari dan jam.`,
      },
      {
        label: 'Minta penawaran', keywords: ['penawaran', 'estimasi biaya'],
        body: `Untuk mendapat penawaran, kirim di sini:\n1. Nama dan lokasi pekerjaan\n2. Pekerjaan yang dibutuhkan, dengan foto kalau ada\n3. Kapan pekerjaan perlu selesai\n\nPenawaran kami kirim dalam ${GAP}: jam atau hari.`,
      },
    ],
  },
}

/** The replies of an example, ready to save. */
export const exampleReplies = ({ replies }: NicheExample): AutoReplyInput[] =>
  replies.map(({ label, keywords, body }) => ({
    kind: 'reply', name: label, body, matchMode: 'word', keywords, isWelcome: false, enabled: false, options: [],
  }))

/** Its menu, for the ids that the replies got. */
export const exampleMenu = ({ menu, replies }: NicheExample, ids: number[]): AutoReplyInput => ({
  kind: 'menu', name: 'Menu utama', body: menu, matchMode: 'exact', keywords: ['menu'], isWelcome: true, enabled: false,
  options: [
    ...replies.map(({ label }, index) => ({ id: null, label, action: 'open' as const, targetId: ids[index]!, body: null })),
    { id: null, label: 'Hubungi tim', action: 'human' as const, targetId: null, body: DEFAULT_HUMAN_TEXT },
  ],
})
