import { resetTemplate, saveTemplate } from '@/features/event/mail-http'

/** One email template for all events: save it, or take it away to follow the one behind it again. */
export const PUT = saveTemplate('global')
export const DELETE = resetTemplate('global')
