/** @jsxImportSource react */
import { HardDrive } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

export default function R2BackupNote() {
  return (
    <Alert role="note">
      <HardDrive aria-hidden />
      <AlertTitle>File lampiran di Cloudflare R2 tidak ikut dalam file .sql</AlertTitle>
      <AlertDescription>
        <p>
          Daftar metadata file pada tabel <code>ak_files</code> ikut tersimpan di backup database ini, tetapi isi file
          yang diunggah ke widget <code>file</code> dan form <code>file_upload</code> tersimpan terpisah di bucket
          Cloudflare R2 (<code>FILES</code>). Cadangkan bucket R2 secara berkala jika diperlukan.
        </p>
      </AlertDescription>
    </Alert>
  )
}
