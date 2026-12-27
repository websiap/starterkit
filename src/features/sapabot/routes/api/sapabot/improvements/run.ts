import { runByHand } from '@/features/sapabot/automation/by-hand'
import { runFlywheel } from '@/features/sapabot/automation/flywheel'
import { ownerOnly } from '@/features/sapabot/owner-only'

export const POST = ownerOnly('mencari perbaikan', (c) => runByHand(c, 'improvement', () => runFlywheel(c.env), result => result.created))
