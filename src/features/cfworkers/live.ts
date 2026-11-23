// The Worker detail sheet: read live from Cloudflare when it opens, one call per section, each allowed to fail on its
// own. Runs inside the Durable Object. Field names follow Cloudflare's API reference; Workers Builds responses are not
// documented ("unknown"), so they are read defensively.
import type { RpcContext } from '@/server/plugin'
import { CfError, cfFetch } from '@/features/cf/api'
import { openToken } from '@/features/cf/crypto'
import { sealedFor } from '@/features/cf/server'
import type { WorkerDetail } from './contract'
import { repoFromTriggers } from './repo'
import { scriptOf } from './server'

type Any = Record<string, unknown>
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? v as Any : {})
const list = (v: unknown, ...keys: string[]): unknown[] => (Array.isArray(v) ? v : keys.map((k) => obj(v)[k]).find(Array.isArray) as unknown[] ?? [])
const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
const num = (v: unknown) => (typeof v === 'number' ? v : null)
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null)
const message = (annotations: unknown) => str(obj(annotations)['workers/message'])

export type Failure = { ok: false; status: 403 | 404; error: string }

export async function workerDetail(ctx: RpcContext, accountId: string, name: string): Promise<({ ok: true } & WorkerDetail) | Failure> {
  const script = scriptOf(ctx.sql, accountId, name)
  const sealed = script ? sealedFor(ctx.sql, accountId) : null
  if (!script || !sealed) return { ok: false, status: 404, error: 'Worker tidak ditemukan di akun ini.' }
  if (sealed.status !== 'ok' || !script.perms.includes('workers')) return { ok: false, status: 403, error: 'Token akun ini tidak bisa membaca Workers.' }
  const token = await openToken(ctx.env, sealed)
  const base = `/accounts/${accountId}/workers/scripts/${encodeURIComponent(name)}`
  const canCi = script.perms.includes('ci') && !!script.tag
  const errors: string[] = []
  const section = async <T>(label: string, path: string, read: (result: unknown) => T): Promise<T | null> => {
    try {
      return read(await cfFetch<unknown>(token, path))
    } catch (error) {
      if (!(error instanceof CfError)) throw error
      errors.push(`${label}: ${error.message}`)
      return null
    }
  }
  const [deployment, versions, settings, schedules, triggers, builds] = await Promise.all([
    section('Deployment', `${base}/deployments`, (r) => {
      const d = obj(list(r, 'deployments')[0])
      if (!d.id && !d.created_on) return null
      return {
        created_on: str(d.created_on), author_email: str(d.author_email), source: str(d.source), message: message(d.annotations),
        versions: list(d.versions).map(obj).map((v) => ({ version_id: str(v.version_id) ?? '', percentage: num(v.percentage) ?? 0 })),
      }
    }),
    section('Versi', `${base}/versions?per_page=5`, (r) => list(r, 'items', 'versions').slice(0, 5).map(obj).map((v) => {
      const meta = obj(v.metadata)
      return { id: str(v.id) ?? '', number: num(v.number), created_on: str(meta.created_on) ?? str(v.created_on), author_email: str(meta.author_email), source: str(meta.source), message: message(v.annotations) }
    })),
    section('Pengaturan', `${base}/settings`, (r) => {
      const s = obj(r)
      return {
        compatibility_date: str(s.compatibility_date), compatibility_flags: list(s.compatibility_flags).filter((f): f is string => typeof f === 'string'),
        usage_model: str(s.usage_model), placement: str(obj(s.placement).mode), logpush: bool(s.logpush), observability: bool(obj(s.observability).enabled),
        bindings: list(s.bindings).map(obj).map((b) => ({ type: str(b.type) ?? '?', name: str(b.name) ?? '?' })),
      }
    }),
    section('Cron', `${base}/schedules`, (r) => list(r, 'schedules').map(obj).map((s) => str(s.cron)).filter((c): c is string => !!c)),
    canCi ? section('Repo', `/accounts/${accountId}/builds/workers/${script.tag}/triggers`, (r) => r) : Promise.resolve(null),
    canCi ? section('Build', `/accounts/${accountId}/builds/workers/${script.tag}/builds?per_page=5`, (r) => list(r, 'builds', 'items').slice(0, 5).map(obj).map((b) => {
      const meta = obj(b.build_trigger_metadata)
      return {
        id: str(b.build_uuid) ?? '', status: str(b.status), outcome: str(b.build_outcome), branch: str(meta.branch),
        commit: str(meta.commit_hash) ?? str(meta.commit), message: str(meta.commit_message), created_on: str(b.created_on),
      }
    })) : Promise.resolve(null),
  ])
  const repo = triggers ? repoFromTriggers(triggers) : script.repo
  return {
    ok: true, name, account_id: accountId, account_name: script.account_name, workers_dev: script.workers_dev, repo, canCi,
    deployment, versions, settings, schedules, builds, rawTriggers: triggers && !repo ? triggers : null, errors,
  }
}
