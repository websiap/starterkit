// The project's public pages (src/project/public.tsx, only in a project): `Layout` replaces the starter's header
// and footer around every server-rendered page, `NotFound` the content of the 404 page. Both are optional.
import type { Child, FC } from 'hono/jsx'

export type ProjectPublic = { Layout?: FC<{ children: Child }>; NotFound?: FC }

export const PROJECT_PUBLIC: ProjectPublic = Object.values(import.meta.glob<ProjectPublic>('/src/project/public.tsx', { eager: true }))[0] ?? {}
