// The organizer's settings (Admin > Pengaturan): the public profile, Duitku, and the default transfer instructions.
// Pure: the admin bundle and the Durable Object both import it.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'event-organizer', title: 'Penyelenggara', description: 'Tampil di halaman depan situs.', order: 50 },
    { id: 'event-payments', title: 'Pembayaran', description: 'Duitku untuk pembayaran online, dan instruksi transfer manual. Uji koneksi di Penjualan > Pembayaran.', order: 60 },
  ],
  settings: {
    'event.organizerAbout': {
      section: 'event-organizer', type: 'textarea', label: 'Tentang penyelenggara', maxLength: 2000, default: '', public: true,
      description: 'Satu atau dua paragraf di bawah nama penyelenggara.',
    },
    'event.organizerContact': {
      section: 'event-organizer', type: 'text', label: 'Kontak', maxLength: 200, default: '', public: true,
      description: 'Nomor WhatsApp atau email yang bisa dihubungi pembeli. Kalau ada alamat emailnya, permintaan refund dari pembeli juga dikabarkan ke sana.',
    },
    'event.organizerWebsite': {
      section: 'event-organizer', type: 'text', label: 'Situs web', maxLength: 200, default: '', public: true, pattern: /^(https:\/\/\S+)?$/,
      description: 'Alamat lengkap diawali https://.',
    },
    'event.organizerInstagram': {
      section: 'event-organizer', type: 'text', label: 'Instagram', maxLength: 30, default: '', public: true, pattern: /^[A-Za-z0-9._]*$/,
      description: 'Nama akun tanpa @.',
    },
    'event.duitkuMerchantCode': {
      section: 'event-payments', type: 'text', label: 'Duitku: merchant code', maxLength: 20, default: '', pattern: /^[A-Za-z0-9]*$/,
      description: 'Dari dashboard Duitku, menu Proyek. Kosongkan untuk mematikan pembayaran online.',
    },
    'event.duitkuApiKey': { section: 'event-payments', type: 'secret', label: 'Duitku: API key', env: 'DUITKU_API_KEY' },
    'event.duitkuMode': {
      section: 'event-payments', type: 'select', label: 'Duitku: mode', default: 'production',
      options: [{ value: 'production', label: 'Produksi (uang sungguhan)' }, { value: 'sandbox', label: 'Sandbox (uji coba)' }],
    },
    'event.duitkuQrisMethod': {
      section: 'event-payments', type: 'text', label: 'Duitku: kode metode QRIS', maxLength: 4, default: 'SP', pattern: /^[A-Z0-9]{2,4}$/,
      description: 'Kode metode QRIS yang aktif di proyek Duitku Anda, mis. SP atau NQ.',
    },
    'event.transferInstructions': {
      section: 'event-payments', type: 'textarea', label: 'Instruksi transfer manual', maxLength: 2000, default: '',
      description: 'Bank, nomor rekening, dan nama pemilik. Dipakai acara yang membuka transfer manual, kecuali acara itu punya instruksinya sendiri.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
