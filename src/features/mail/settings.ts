import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { isAddress } from './contract'

const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

const declaration = defineSettings({
  sections: [
    { id: 'mail', title: 'Email (SMTP)', description: 'Server SMTP untuk mengirim email dari aplikasi.', order: 400, toggle: 'mail.enabled' },
  ],
  settings: {
    'mail.enabled': { section: 'mail', type: 'boolean', label: 'Kirim email', description: 'Email dikirim setelah host, alamat pengirim, dan kata sandi tersimpan.', default: false },
    'mail.host': {
      section: 'mail', type: 'text', label: 'Host SMTP', description: 'Contoh: mail.perusahaan.id', default: '', maxLength: 253,
      validate: value => !value || HOST.test(value) ? null : 'Isi nama host yang valid, tanpa http:// dan tanpa port.',
    },
    'mail.port': {
      section: 'mail', type: 'number', label: 'Port', description: '465 untuk TLS langsung, 587 untuk STARTTLS.', default: 465, min: 1, max: 65535, integer: true,
      validate: value => value === 25 ? 'Port 25 diblokir Cloudflare. Pakai 465 atau 587.' : null,
    },
    'mail.security': {
      section: 'mail', type: 'select', label: 'Keamanan koneksi', default: 'tls',
      options: [{ value: 'tls', label: 'TLS langsung (biasanya port 465)' }, { value: 'starttls', label: 'STARTTLS (biasanya port 587)' }],
    },
    'mail.username': { section: 'mail', type: 'text', label: 'Nama pengguna SMTP', description: 'Biasanya alamat email akun pengirim.', default: '', maxLength: 254 },
    'mail.password': {
      section: 'mail', type: 'secret', label: 'Kata sandi SMTP', maxLength: 1024, clearOn: ['mail.host', 'mail.username'],
      description: 'Disimpan terenkripsi. Terhapus otomatis jika host atau nama pengguna diganti.',
    },
    'mail.fromAddress': {
      section: 'mail', type: 'text', label: 'Alamat pengirim', description: 'Contoh: noreply@perusahaan.id. Harus diizinkan oleh server SMTP.', default: '', maxLength: 254,
      validate: value => !value || isAddress(value) ? null : 'Isi alamat email yang valid.',
    },
    'mail.fromName': { section: 'mail', type: 'text', label: 'Nama pengirim', description: 'Kosongkan untuk memakai judul situs.', default: '', maxLength: 100 },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
