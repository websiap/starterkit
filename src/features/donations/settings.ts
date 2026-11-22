import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'donations-accounts', title: 'Akun donatur', description: 'Pendaftaran akun donatur dan penggalang.', order: 200 },
    { id: 'donations-campaign-pages', title: 'Halaman kampanye', description: 'Tampilan bawaan halaman kampanye. Setiap kampanye bisa mengatur ulang lewat Tampilan halaman di workspacenya.', order: 210 },
    { id: 'donations-embeds', title: 'Embed', description: 'Daftar kampanye dan potongan halaman yang bisa dipasang di situs lain sebagai iframe.', order: 215 },
    { id: 'donations-receipts', title: 'Kuitansi', description: 'Tampilan kuitansi publik di /kuitansi/<nomor invoice> yang dibuka lewat kode QR dan bisa dicetak atau diunduh dari browser.', order: 220 },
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
    'donations.embedOrigins': {
      section: 'donations-embeds', type: 'textarea', label: 'Origin yang boleh memasang embed', default: '', maxLength: 500, public: true,
      description: 'Satu origin per baris, misalnya https://yayasan.org. Hanya halaman dari origin ini yang boleh menampilkan embed; origin lain ditolak peramban. Kosongkan berarti hanya situs ini.',
    },
    'donations.receiptTitle': {
      section: 'donations-receipts', type: 'text', label: 'Judul kuitansi', default: 'Kuitansi donasi', maxLength: 60, public: true,
      description: 'Tercetak di atas kuitansi, di bawah nama organisasi.',
    },
    'donations.receiptOrg': {
      section: 'donations-receipts', type: 'text', label: 'Nama organisasi', default: '', maxLength: 80, public: true,
      description: 'Nama yang tercetak paling atas. Kosongkan untuk memakai nama situs.',
    },
    'donations.receiptAddress': {
      section: 'donations-receipts', type: 'textarea', label: 'Alamat & kontak', default: '', maxLength: 300, public: true,
      description: 'Satu atau dua baris di bawah nama organisasi. Kosongkan bila tidak perlu.',
    },
    'donations.receiptNote': {
      section: 'donations-receipts', type: 'textarea', label: 'Catatan penutup', default: 'Terima kasih atas donasi Anda. Semoga menjadi kebaikan yang berlanjut.', maxLength: 300, public: true,
      description: 'Kalimat penutup di bagian bawah kuitansi.',
    },
    'donations.receiptShowQr': {
      section: 'donations-receipts', type: 'boolean', label: 'Tampilkan kode QR', default: true, public: true,
      description: 'Kode QR membuka halaman pernyataan publik kuitansi ini. Matikan bila kuitansi akan dibagikan sebagai gambar.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
