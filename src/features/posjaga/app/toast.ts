import { toast as show } from 'sonner'

// At the top: the starter's place, the bottom, covers the phone's bar and the save button of the next form.
const top = { position: 'top-center', duration: 2500 } as const
export const toast = {
  success: (text: string) => show.success(text, top),
  info: (text: string) => show.info(text, top),
  error: (text: string) => show.error(text, { ...top, duration: 6000 }),
}
