// The attendance settings an admin edits in /admin/settings. The rest of the code reads them through `getSettings(sql)`
// (attendance/config.ts), which keeps the shape it had before these moved onto the settings engine (docs/settings/SPEC.md).
import { TIMEZONES } from '@/features/common/time'
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'attendance', title: 'Absensi', description: 'Berlaku untuk semua karyawan.', order: 300 }],
  settings: {
    'attendance.lateToleranceMin': {
      section: 'attendance',
      type: 'number',
      label: 'Toleransi keterlambatan (menit)',
      description: 'Absen masuk setelah jam shift ditambah toleransi ini dihitung terlambat.',
      default: 15,
      min: 0,
      max: 240,
      integer: true,
    },
    'attendance.timezone': {
      section: 'attendance',
      type: 'select',
      label: 'Zona waktu',
      description: 'Menentukan jam shift dan batas pergantian hari.',
      default: 'Asia/Jakarta',
      options: TIMEZONES.map(({ value, label }) => ({ value, label })),
    },
    'attendance.periodEndDay': {
      section: 'attendance',
      type: 'select',
      label: 'Periode absensi ditutup tanggal',
      description: 'Hari terakhir yang dihitung di Rekap bulanan dan Riwayat karyawan, untuk menyesuaikan dengan tanggal gajian. Contoh: tanggal 24 berarti periode Desember adalah 25 November–24 Desember. Jika diubah, rekap bulan-bulan lama ikut dihitung ulang, jadi simpan ekspor CSV setiap gajian.',
      default: 'last',
      // Up to 28, so that every month has the day.
      options: [{ value: 'last', label: 'Akhir bulan' }, ...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Tanggal ${i + 1}` }))],
    },
    'attendance.requireFace': {
      section: 'attendance',
      type: 'boolean',
      label: 'Wajibkan verifikasi wajah saat check-in dan check-out',
      description: 'Bawaannya mati: cukup selfie. Jika dinyalakan, karyawan mendaftarkan wajahnya sendiri (menu Akun → Wajah saya; admin bisa mereset di halaman Karyawan). Pencocokan dihitung di browser karyawan, jadi ini mencegah titip absen biasa, bukan kontrol keamanan penuh.',
      default: false,
    },
    'attendance.allowOutside': {
      section: 'attendance',
      type: 'boolean',
      label: 'Terima absen di luar area dengan persetujuan admin',
      description: 'Bawaannya menyala: karyawan yang berada di luar radius bisa mengirim absen dengan alasan dan foto. Absen itu baru dihitung setelah Anda setujui di halaman Perlu dicek. Jika dimatikan, absen di luar radius langsung ditolak.',
      default: true,
    },
    'attendance.allowPhotoUpload': {
      section: 'attendance',
      type: 'boolean',
      label: 'Izinkan memilih foto dari perangkat',
      description: 'Bawaannya mati: selfie hanya dari kamera langsung. Jika dinyalakan, dialog selfie menampilkan tombol "Pilih foto" (berguna jika kamera tidak bisa dibuka). Hanya mengubah dialog; server tidak bisa membedakan foto kamera dari foto unggahan.',
      default: false,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
