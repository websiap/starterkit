import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'

export const renderer = jsxRenderer(({ children }) => {
  const path = useRequestContext().req.path
  const admin = path === '/admin' || path.startsWith('/admin/')
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content="Catatan, cerita, dan ide dari Ruang." />
        <title>Ruang — catatan & cerita</title>
        <ViteClient />
        {admin ? <Link href="/src/admin/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />}
      </head>
      <body>{children}</body>
    </html>
  )
})
