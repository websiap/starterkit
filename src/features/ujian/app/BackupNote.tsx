/** @jsxImportSource react */
import { Alert, AlertDescription } from '@/ui/components/alert'

/** On the admin Backup page: what the file leaves out. */
export function BackupNote() {
  return <Alert role="note"><AlertDescription><p>Gambar dan audio soal <strong>tidak ikut</strong> dalam file backup. Berkasnya tersimpan di Cloudflare R2, bucket <strong>ruangujian-files</strong> kecuali namanya diganti saat pemasangan; salin isinya terpisah. Bank soal, ujian, jawaban, dan nilai ikut semua.</p></AlertDescription></Alert>
}
