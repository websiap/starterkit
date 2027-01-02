// The menus and head of the page being rendered: the route that fetched the page puts them here, and the public layout
// (src/project/public.tsx) and head (src/project/head.tsx) read them, so a page needs one call to the Durable Object.
import type { PageHead, SiteFrame } from './contract'

// One request, one context: a WeakMap keeps this request-scoped.
const frames = new WeakMap<object, SiteFrame>()

export function setSiteFrame(c: object, frame: SiteFrame | undefined) {
  if (frame) frames.set(c, frame)
}
export const siteFrameOf = (c: object) => frames.get(c)

const heads = new WeakMap<object, PageHead>()

export function setPageHead(c: object, head: PageHead | undefined) {
  if (head) heads.set(c, head)
}
export const pageHeadOf = (c: object) => heads.get(c)
