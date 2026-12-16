// The social links' icons on the storefront, as inline SVG (server-rendered, no icon font). Paths from Lucide
// (ISC licence); Lucide has no brand logos, so each network gets a plain symbol, as in the prototype.
import type { SocialKind } from '../profile'

type Node = [tag: 'path' | 'circle' | 'rect', attributes: Record<string, string>]
const ICONS: Record<SocialKind, Node[]> = {
  instagram: [['rect', { width: '20', height: '20', x: '2', y: '2', rx: '5' }], ['circle', { cx: '12', cy: '12', r: '4' }], ['circle', { cx: '17.5', cy: '6.5', r: '.5' }]],
  tiktok: [['path', { d: 'M9 18V5l12-2v13' }], ['circle', { cx: '6', cy: '18', r: '3' }], ['circle', { cx: '18', cy: '16', r: '3' }]],
  youtube: [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }], ['path', { d: 'm9 8 6 4-6 4Z' }]],
  whatsapp: [['path', { d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719' }]],
  facebook: [['path', { d: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z' }]],
  x: [['path', { d: 'M4 4l16 16' }], ['path', { d: 'M20 4 4 20' }]],
  website: [['circle', { cx: '12', cy: '12', r: '10' }], ['path', { d: 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20' }], ['path', { d: 'M2 12h20' }]],
  email: [['path', { d: 'm22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7' }], ['rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' }]],
}

export function SocialIcon({ kind }: { kind: SocialKind }) {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {ICONS[kind].map(([tag, a]) => (tag === 'path' ? <path {...a} /> : tag === 'circle' ? <circle {...a} /> : <rect {...a} />))}
  </svg>
}
