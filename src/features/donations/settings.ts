import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'donations-accounts', title: 'Akun donatur', description: 'Pendaftaran akun donatur dan penggalang.', order: 200 },
    { id: 'donations-campaign-pages', title: 'Halaman kampanye', description: 'Tampilan bawaan halaman kampanye. Setiap kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.', order: 210 },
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
    'donations.campaignMenuType': {
      section: 'donations-campaign-pages', type: 'select', label: 'Susunan bagian halaman', default: 'tab', public: true,
      options: [{ value: 'tab', label: 'Tab' }, { value: 'list', label: 'Bersusun' }],
      description: 'Tab menampilkan bagian halaman kampanye sebagai tab; Bersusun menampilkannya berurutan ke bawah. Kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.',
    },
    'donations.campaignReadmore': {
      section: 'donations-campaign-pages', type: 'boolean', label: 'Potong cerita panjang', default: true, public: true,
      description: 'Tampilkan tombol “Baca selengkapnya” pada cerita yang panjang di halaman kampanye. Kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
