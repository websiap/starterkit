import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'donations-accounts', title: 'Akun donatur', description: 'Pendaftaran akun donatur dan penggalang.', order: 200 },
  ],
  settings: {
    'donations.signupOpen': {
      section: 'donations-accounts', type: 'boolean', label: 'Pendaftaran akun', default: false, public: true,
      description: 'Izinkan donatur dan penggalang membuat akun sendiri di /daftar. Donasi tanpa akun tetap bisa.',
    },
    'donations.signupConsent': {
      section: 'donations-accounts', type: 'textarea', label: 'Persetujuan saat mendaftar', default: '', maxLength: 500, public: true,
      description: 'Jika diisi, pendaftar harus mencentang pernyataan ini. Kosongkan bila tidak perlu.',
    },
    'donations.csWhatsapp': {
      section: 'donations-accounts', type: 'text', label: 'Nomor WhatsApp organisasi', default: '', maxLength: 24,
      description: 'Nomor WhatsApp yang menerima kode verifikasi member (kode dikirim member dari WhatsApp-nya sendiri). Format bebas, misalnya 0812-3456-7890. Kosongkan untuk menutup verifikasi nomor.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
