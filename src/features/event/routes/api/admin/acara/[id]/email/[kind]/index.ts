import { resetTemplate, saveTemplate } from '@/features/event/mail-http'

/** One email template of one event: save it, or take it away to follow the one behind it again. */
export const PUT = saveTemplate('event')
export const DELETE = resetTemplate('event')
