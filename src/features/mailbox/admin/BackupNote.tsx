/** @jsxImportSource react */
import { Paperclip } from 'lucide-react'
import { MAX_BODY_TEXT } from '@/features/mailbox/contract'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

const number = new Intl.NumberFormat('id-ID')

/** The Backup page's note (`backupNote`): the file holds the text of each email; everything in the MAIL bucket stays out. */
export function BackupNote() {
  return <Alert role="note">
    <Paperclip aria-hidden />
    <AlertTitle>Lampiran email tidak ikut</AlertTitle>
    <AlertDescription>
      <p>Backup lengkap berisi teks setiap email (paling banyak {number.format(MAX_BODY_TEXT)} huruf per email), pengirim, subjek, alamat, dan label. Lampiran, email asli (file .eml), dan tampilan email dengan gambar dan warna tidak ada di dalamnya. Semua itu hanya tersimpan di akun Cloudflare pemilik aplikasi.</p>
      <p>Untuk menyimpan lampiran penting, buka emailnya, tekan nama lampirannya, lalu simpan filenya di komputer Anda. Tombol .eml menyimpan email utuh beserta semua lampirannya.</p>
      <p>Email yang sudah dihapus permanen kehilangan lampirannya untuk selamanya. Kalau data dipulihkan ke waktu sebelum email itu dihapus, hanya teksnya yang kembali.</p>
    </AlertDescription>
  </Alert>
}
