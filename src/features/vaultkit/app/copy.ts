import { toast } from 'sonner'

/** Copies a value and says so by its name, never showing it. */
export async function copyText(value: string, label: string) {
  try { await navigator.clipboard.writeText(value); toast.success(`${label} disalin.`) }
  catch { toast.error('Browser menolak menyalin. Tampilkan isinya, lalu salin sendiri.') }
}
