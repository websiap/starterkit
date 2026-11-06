import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { APP_NAME } from '@/app.config'

export const renderer = jsxRenderer(({ children }) => {
  const path = useRequestContext().req.path
  // SPA areas and account screens use the Tailwind theme; public SSR pages use the plain stylesheet.
  const spa = /^\/(app|admin)(\/|$)/.test(path) || /^\/(login|setup|signup|password)$/.test(path)
  return (
    <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{APP_NAME}</title>
        <ViteClient />
        {spa ? <Link href="/src/ui/style.css" rel="stylesheet" /> : <Link href="/src/style.css" rel="stylesheet" />}
      </head>
      <body>{children}</body>
    </html>
  )
})
