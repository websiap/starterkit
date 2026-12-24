import { noteAction } from '@/features/armada/http'

export const POST = noteAction((db, userId, id, note) => db.armadaReopenBooking(userId, id, note))
