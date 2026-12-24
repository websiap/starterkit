// Icons the public pages draw besides the ones an admin picks (icons.ts).
import * as check from 'lucide-react/icons/check'
import * as code from 'lucide-react/icons/code-xml'
import * as fileText from 'lucide-react/icons/file-text'
import * as info from 'lucide-react/icons/info'
import * as key from 'lucide-react/icons/key'
import * as lock from 'lucide-react/icons/lock'
import * as messageCircle from 'lucide-react/icons/message-circle'
import * as send from 'lucide-react/icons/send'
import * as server from 'lucide-react/icons/server'
import * as x from 'lucide-react/icons/x'
import { APP_ICONS, nodes } from '../icons'

export const GLYPHS = {
  check: nodes(check),
  code: nodes(code),
  'file-text': nodes(fileText),
  'heart-pulse': APP_ICONS['heart-pulse'].node,
  info: nodes(info),
  key: nodes(key),
  lock: nodes(lock),
  'message-circle': nodes(messageCircle),
  send: nodes(send),
  server: nodes(server),
  store: APP_ICONS.store.node,
  wallet: APP_ICONS.wallet.node,
  x: nodes(x),
}
export type GlyphName = keyof typeof GLYPHS
