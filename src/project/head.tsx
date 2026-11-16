import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'

// /app (the meal helper, its own layout) has its own look: its fonts and stylesheet, without the starter's.
const kitchen = (path: string) => /^\/app(\/|$)/.test(path)

export const starterStylesheet = (path: string) => !kitchen(path)

export default function Head() {
  if (!kitchen(useRequestContext().req.path)) return null
  return <>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
    <Link href="/src/features/meals/app/styles.css" rel="stylesheet" />
  </>
}
