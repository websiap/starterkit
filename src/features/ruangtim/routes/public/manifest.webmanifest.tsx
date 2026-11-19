import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { manifestOf } from '../../logo'

// The web app manifest, built from the company name, the short name, and the logo (settings), so each installation
// carries its company's identity. Short cache: installed apps re-read it now and then (SPEC "Phase 5").
export const GET: Handler<Env> = c => new Response(JSON.stringify(manifestOf(c.get('publicSettings') ?? {})), {
  headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
})
