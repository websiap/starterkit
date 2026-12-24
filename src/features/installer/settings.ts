import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { isHttpsUrl, whatsappDigits } from './site'

// None is `public`: public settings are sent to every visitor whatever they say, and a number whose help is off, or an
// owner's half-filled details, must not be. Pages get what may be shown from `installerPublicState` (site.ts).
const url = (value: string) => !value || isHttpsUrl(value) ? null : 'Alamat harus diawali https://.'

const declaration = defineSettings({
  sections: [
    { id: 'installer-whatsapp', title: 'Bantuan WhatsApp', description: 'Tombol “Tanya lewat WhatsApp” di halaman depan dan halaman aplikasi. Selama mati, tidak ada halaman yang menyebutnya.', order: 10, toggle: 'installer.whatsappOn' },
    { id: 'installer-about', title: 'Tentang & Kontak', description: 'Siapa di balik WebSIAP. Halaman Tentang & Kontak baru ada setelah nama, email, dan ceritanya terisi.', order: 20 },
    { id: 'installer-legal', title: 'Privasi, Ketentuan, dan lisensi', description: 'Kedua halaman baru ada setelah diterbitkan di sini dan nama serta email di Tentang & Kontak terisi. Minta orang yang paham hukum membacanya dulu.', order: 30 },
  ],
  settings: {
    'installer.whatsappOn': { section: 'installer-whatsapp', type: 'boolean', label: 'Tampilkan bantuan WhatsApp', description: 'Tombolnya baru muncul kalau nomornya juga terisi.', default: false },
    'installer.whatsappNumber': { section: 'installer-whatsapp', type: 'text', label: 'Nomor WhatsApp', description: 'Nomor khusus WebSIAP, bukan nomor pribadi. Semua pengunjung bisa melihatnya.', default: '', maxLength: 30, validate: value => !value || whatsappDigits(value) ? null : 'Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.' },
    'installer.whatsappMessage': { section: 'installer-whatsapp', type: 'textarea', label: 'Pesan pembuka', description: '{aplikasi} diganti nama aplikasi yang sedang dibuka.', default: 'Halo WebSIAP, saya ingin bertanya tentang {aplikasi}.', maxLength: 300, validate: value => value ? null : 'Isi pesan pembuka.' },
    'installer.whatsappHours': { section: 'installer-whatsapp', type: 'text', label: 'Jam membalas', description: 'Misalnya: Senin sampai Jumat, 09.00–16.00 WIB. Kosong: tidak ditulis di halaman.', default: '', maxLength: 80 },
    'installer.whatsappRetentionDays': { section: 'installer-whatsapp', type: 'number', label: 'Obrolan dihapus setelah (hari)', description: 'Ditulis di halaman Privasi, jadi isi hanya kalau memang dijalankan. 0: belum ditentukan, tidak ditulis.', default: 0, min: 0, max: 3650, integer: true },

    'installer.ownerName': { section: 'installer-about', type: 'text', label: 'Nama orang atau usaha', default: '', maxLength: 80 },
    'installer.ownerCity': { section: 'installer-about', type: 'text', label: 'Kota', description: 'Boleh kosong.', default: '', maxLength: 80 },
    'installer.contactEmail': { section: 'installer-about', type: 'text', label: 'Email kontak', description: 'Untuk pertanyaan dan permintaan soal data pribadi. Semua pengunjung bisa melihatnya.', default: '', validate: value => !value || /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) ? null : 'Email tidak valid.' },
    'installer.aboutStory': { section: 'installer-about', type: 'textarea', label: 'Cerita singkat', description: 'Siapa yang membuat WebSIAP dan kenapa. Pisahkan paragraf dengan baris kosong.', default: '', maxLength: 2000 },

    'installer.privacyOn': { section: 'installer-legal', type: 'boolean', label: 'Terbitkan halaman Privasi', description: 'Butuh lama simpan cadangan di bawah.', default: false },
    'installer.termsOn': { section: 'installer-legal', type: 'boolean', label: 'Terbitkan halaman Ketentuan', default: false },
    'installer.backupRetentionDays': { section: 'installer-legal', type: 'number', label: 'Cadangan database WebSIAP dihapus setelah (hari)', description: 'Data akun yang sudah dihapus masih ada di cadangan sampai saat itu. Isi hanya kalau memang dijalankan. 0: belum ditentukan.', default: 0, min: 0, max: 3650, integer: true },
    'installer.licenseName': { section: 'installer-legal', type: 'text', label: 'Lisensi aplikasi', description: 'Nama lisensi yang sudah Anda pilih. Kosong: tidak disebut di halaman mana pun.', default: '', maxLength: 80 },
    'installer.licenseUrl': { section: 'installer-legal', type: 'text', label: 'Alamat teks lisensi', default: '', validate: url },
    'installer.sourceUrl': { section: 'installer-legal', type: 'text', label: 'Alamat kode program', description: 'Dipakai kalimat “kode programnya bisa dilihat siapa saja”. Kosongkan kalau repositorinya tidak lagi publik.', default: 'https://github.com/websiap/starterkit', validate: url },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
