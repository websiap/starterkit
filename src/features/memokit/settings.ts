import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'memokit', title: 'Memokit', description: 'Privasi, pencarian, dan data yang dikirim ke agen AI.', order: 200 }],
  settings: {
    'memokit.privacyMode': {
      section: 'memokit', type: 'select', default: 'mask', label: 'Jika terdeteksi rahasia',
      options: [{ value: 'mask', label: 'Samarkan rahasia' }, { value: 'strict', label: 'Tolak penyimpanan' }],
      description: 'Kata sandi, PIN, dan kunci API yang dikenali disamarkan atau ditolak sebelum disimpan. Tidak semuanya bisa dikenali, jadi sebaiknya jangan menyimpan kata sandi di sini. Catatan lama tidak diubah.',
    },
    'memokit.semanticSearch': {
      section: 'memokit', type: 'boolean', default: true, label: 'Pencarian semantik (menurut arti)',
      description: 'Isi catatan dan dokumen semua akun dikirim ke Workers AI, lalu disimpan sebagai indeks di Vectorize. Keduanya ada di akun Cloudflare Anda. Jika dimatikan: teks baru tidak dikirim lagi, isi indeks dihapus sedikit demi sedikit secara otomatis, dan pencarian memakai kata kunci. Catatan dan dokumen Anda tetap ada. Jika dinyalakan lagi: indeks diisi ulang dari semua catatan dan dokumen. Lihat kemajuannya di menu Perawatan.',
    },
    'memokit.semanticMinScore': {
      section: 'memokit', type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Ambang kemiripan semantik',
      description: 'Hasil vektor dengan kemiripan kosinus di bawah angka ini dibuang. Naikkan jika pencarian yang tidak relevan masih memunculkan hasil; turunkan jika parafrasa yang benar tidak ditemukan.',
    },
    'memokit.mcpFence': {
      section: 'memokit', type: 'boolean', default: true, label: 'Tandai data tersimpan pada hasil MCP',
      description: 'Pisahkan isi memori dari instruksi untuk agen. Nonaktifkan hanya jika klien memerlukan JSON langsung.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
