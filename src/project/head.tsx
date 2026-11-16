import { Link } from 'vite-ssr-components/hono'

// UlasLink's public pages have their own stylesheet (public.css, which includes what they use of the starter's).
export const starterStylesheet = (path: string) => /^\/(app|admin|login|setup|signup|password|activate)(\/|$)/.test(path)

export default function Head({ spa }: { spa: boolean }) {
  return <>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    {!spa && <Link href="/src/project/public.css" rel="stylesheet" />}
  </>
}
