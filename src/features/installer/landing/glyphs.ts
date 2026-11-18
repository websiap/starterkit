// Icons the landing page draws besides the apps' own (icons.ts): the sample apps in the hero, and the section marks.
import * as cake from 'lucide-react/icons/cake'
import * as check from 'lucide-react/icons/check'
import * as fileText from 'lucide-react/icons/file-text'
import * as globe from 'lucide-react/icons/globe'
import * as lock from 'lucide-react/icons/lock'
import * as pill from 'lucide-react/icons/pill'
import * as refreshCw from 'lucide-react/icons/refresh-cw'
import * as server from 'lucide-react/icons/server'
import * as shoppingBasket from 'lucide-react/icons/shopping-basket'
import * as smartphone from 'lucide-react/icons/smartphone'
import * as syringe from 'lucide-react/icons/syringe'
import { APP_ICONS, nodes, type IconNode } from '../icons'

export const GLYPHS = {
  ...Object.fromEntries(Object.entries(APP_ICONS).map(([key, { node }]) => [key, node])),
  cake: nodes(cake),
  check: nodes(check),
  'file-text': nodes(fileText),
  globe: nodes(globe),
  lock: nodes(lock),
  pill: nodes(pill),
  'refresh-cw': nodes(refreshCw),
  server: nodes(server),
  'shopping-basket': nodes(shoppingBasket),
  smartphone: nodes(smartphone),
  syringe: nodes(syringe),
} as Record<string, IconNode>
