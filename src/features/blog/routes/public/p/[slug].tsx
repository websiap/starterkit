import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { publicCache } from '@/features/blog/public/http'
import { PostPage } from '@/features/blog/public/views'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `/p/:slug`: one visible post. */
export const GET: Handler<Env> = async (c) => {
  const post = await database(c.env).blogPublicPost(c.req.param('slug') ?? '')
  if (!post) return c.notFound()
  const settings = c.get('publicSettings')
  const url = absoluteUrl(c, `/p/${post.slug}`)
  const image = post.cover_id ? absoluteUrl(c, `/media/${post.cover_id}`) : undefined
  const author = settings?.['blog.authorName']
  setPageHead(c, {
    title: post.title, description: post.summary, canonical: url, image, type: 'article',
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.summary,
      url, mainEntityOfPage: url, datePublished: post.published_at, dateModified: post.updated_at,
      ...(image ? { image } : {}),
      ...(author ? { author: { '@type': 'Person', name: author } } : {}),
      publisher: { '@type': 'Organization', name: siteTitle(settings) },
      ...(post.tags.length ? { keywords: post.tags.map((tag) => tag.name).join(', ') } : {}),
    },
  })
  publicCache(c)
  return c.render(<PostPage post={post} settings={settings} />)
}
