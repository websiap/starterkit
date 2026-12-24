import { noteAction } from '@/features/armada/http'

export const POST = noteAction((db, userId, id, note) => db.armadaCancelBooking(userId, id, note))
