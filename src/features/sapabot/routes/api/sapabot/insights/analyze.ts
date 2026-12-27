import { runByHand } from '@/features/sapabot/automation/by-hand'
import { analyzePendingConversations } from '@/features/sapabot/automation/insights'
import { ownerOnly } from '@/features/sapabot/owner-only'

export const POST = ownerOnly('menjalankan analisis', (c) => runByHand(c, 'analysis', () => analyzePendingConversations(c.env, { limit: 10 }), result => result.analyzed))
