/** @jsxImportSource react */
import { Images } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

/** The Backup page's note (`backupNote`): media files live in R2, the backup file only lists them. */
export default function BackupNote() {
  return <Alert role="note">
    <Images aria-hidden />
    <AlertTitle>File media tidak ikut</AlertTitle>
    <AlertDescription>
      <p>Gambar, video, dan audio di menu <Link to="/admin/mizwala/media" className="underline underline-offset-4">Media</Link> tidak masuk file backup, hanya daftarnya. Simpan file aslinya di komputer pengurus agar bisa diunggah lagi bila perlu.</p>
    </AlertDescription>
  </Alert>
}
