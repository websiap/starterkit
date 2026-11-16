import type { PublishedPage } from '@/features/cms/pages/contract'
import { PublicLayout } from '@/public/layout'

export function PageDetail({ page }: { page: PublishedPage }) {
  return <PublicLayout><main class="post-page"><nav aria-label="Breadcrumb" class="page-breadcrumb"><ol><li><a href="/">Beranda</a></li>{page.ancestors.map(ancestor => <li><span aria-hidden="true">/</span><a href={ancestor.path}>{ancestor.title}</a></li>)}<li><span aria-hidden="true">/</span><span aria-current="page">{page.title}</span></li></ol></nav><h1>{page.title}</h1><div class="post-content">{page.content}</div></main></PublicLayout>
}
