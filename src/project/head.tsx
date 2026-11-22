import { Link } from 'vite-ssr-components/hono'

/** The project's additions to <head> (src/renderer.tsx): the public pages' own styles, after the starter's. */
export default function ProjectHead({ spa }: { spa: boolean }) {
  return spa ? null : <Link href="/src/project/public.css" rel="stylesheet" />
}
