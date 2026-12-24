/** @jsxImportSource react */
import { Images } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

/** The Backup page's note (`backupNote`): photos live in R2, the backup file holds only their names. */
export default function BackupNote() {
  return <Alert role="note">
    <Images aria-hidden />
    <AlertTitle>Foto tidak ikut dalam backup</AlertTitle>
    <AlertDescription>
      <p>Selfie absen dan lembur, foto laporan kerja, dan lampiran izin tidak masuk file ini. Semuanya tersimpan di bucket R2 aplikasi (binding <code>FILES</code>) di akun Cloudflare Anda.</p>
      <p>Salin bucket itu secara terpisah bila foto perlu disimpan. Foto milik akun yang dihapus ikut terhapus permanen dan tidak bisa dipulihkan dari backup.</p>
    </AlertDescription>
  </Alert>
}
