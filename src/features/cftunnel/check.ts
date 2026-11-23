// The status check of ingress hostnames (docs/cf-manager/SPEC.md "Tunnel"), ported from tunnel-manager's /isup but
// admin-only: it runs in the Worker (no token needed) for hostnames the snapshot knows, never for any URL.
import type { CheckResult } from './contract'

const TIMEOUT = 8000

export async function probe(hostname: string): Promise<CheckResult> {
  const host = hostname.replace(/^\*\./, '')
  const started = Date.now()
  try {
    const response = await fetch(`https://${host}`, {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; cf-manager-check/1.0)' },
    })
    void response.body?.cancel()
    const ray = response.headers.get('cf-ray')
    // 2xx-4xx: the origin answered. 5xx (530 is a tunnel with no connection) means down.
    return { hostname, online: response.status < 500, status: response.status, ms: Date.now() - started, colo: ray?.includes('-') ? ray.split('-').pop()! : null, error: null }
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    return { hostname, online: false, status: null, ms: timedOut ? TIMEOUT : Date.now() - started, colo: null, error: timedOut ? 'Tidak menjawab dalam 8 detik.' : 'Tidak bisa dihubungi.' }
  }
}
