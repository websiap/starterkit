import { toast } from 'sonner'

export async function copyText(text: string, message = 'Disalin ke clipboard.') {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(message)
  } catch {
    toast.error('Tidak dapat menyalin ke clipboard.')
  }
}
