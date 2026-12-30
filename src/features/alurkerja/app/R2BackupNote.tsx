/** @jsxImportSource react */
import { HardDrive } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

export default function R2BackupNote() {
  return (
    <Alert role="note">
      <HardDrive aria-hidden />
      <AlertTitle>File yang diunggah tidak ikut dalam backup ini</AlertTitle>
      <AlertDescription>
        <p>
          Backup ini memuat nama dan daftar file, tetapi tidak memuat isi file yang diunggah ke alur kerja dan tugas.
          Isi file tersimpan terpisah di penyimpanan file (Cloudflare R2) akun Cloudflare Anda. Salin juga dari sana bila
          Anda memerlukan cadangannya.
        </p>
      </AlertDescription>
    </Alert>
  )
}
