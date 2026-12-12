import { Link } from 'vite-ssr-components/hono'

// The public pages' additions to the starter's stylesheet (search form, results, API docs).
export default function Head({ spa }: { spa: boolean }) {
  return spa ? null : <Link href="/src/project/public.css" rel="stylesheet" />
}
