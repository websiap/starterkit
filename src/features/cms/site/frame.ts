// The menus of the page being rendered: the route that fetched the page puts them here, and the public layout
// (src/project/public.tsx) reads them, so a page needs one call to the Durable Object.
import type { SiteFrame } from './contract'

// One request, one context: a WeakMap keeps this request-scoped.
const frames = new WeakMap<object, SiteFrame>()

export function setSiteFrame(c: object, frame: SiteFrame | undefined) {
  if (frame) frames.set(c, frame)
}
export const siteFrameOf = (c: object) => frames.get(c)
