// QRIS Bridge's public styles (the guide, the pay page, the header links), after the starter's src/style.css.
// The SPAs keep the starter's theme.
import { Link } from 'vite-ssr-components/hono'

export default function Head({ spa }: { spa: boolean }) {
  return spa ? null : <Link href="/src/project/theme.css" rel="stylesheet" />
}
