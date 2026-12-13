/** @jsxImportSource react */
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'

export const BackupNote = () => <Alert role="note">
  <AlertTitle>Foto dan rekaman suara tidak ikut</AlertTitle>
  <AlertDescription>File ini berisi semua laporan, tamu, dan kejadian. Foto dan rekaman tersimpan terpisah di R2 (bucket posjaga-files). Selama bucket itu tidak dihapus, foto tetap tampil setelah database dipulihkan.</AlertDescription>
</Alert>
