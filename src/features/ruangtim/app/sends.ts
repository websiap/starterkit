import { cachedMe } from './me'
import { isDown } from './offline'
import { write } from './write'
import { sendStore } from './send-store'
export type { PendingSend } from './send-store'

export const { clearSends, useSends, sendEntry, retrySend, dismissSend } = sendStore(() => cachedMe()?.id, () => isDown(), write)
