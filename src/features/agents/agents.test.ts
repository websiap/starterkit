import { afterEach, describe, expect, it, vi } from 'vitest'
import { SELF, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { decryptSecret } from '@/features/settings/crypto'
import { dumpChunks, ROWLESS_TABLES } from '@/features/backup/dump'
import type { AlertsOverview } from '@/features/alerts/contract'
import { alertsOn, saveAlerts, stubTelegram, TOKEN } from '@/features/alerts/test-kit'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { decodeCbor, encodeCbor } from './cbor'
import { base64ToBytes, generateHubEd25519Keypair, sha256Hex, signEd25519, verifyEd25519 } from './crypto'
import {
  ACTION,
  addSampleToBucket,
  AGENT_TAG,
  BUCKET_SECONDS,
  bucketStart,
  CLOSE,
  CONTAINER_ERRORS,
  dockerComposeYaml,
  DOWN_AFTER_MS,
  HANDSHAKE_TIMEOUT_MS,
  HUB_KEY_AAD,
  HUB_KEY_MISSING_ERROR,
  HUB_NAME,
  HISTORY_RETENTION_SECONDS,
  installScriptCommand,
  MAX_ATTACHMENT_BYTES,
  MAX_SYSTEMS,
  SERVER_ERRORS,
  serverTag,
  type DecodedCombinedData,
  type ContainersResponse,
  type ServerCredentialsResponse,
  type ServerDetailResponse,
  type ServerListResponse,
} from './contract'
import { createSystem, ensureHubKey, signToken } from './server'

const mainDb = () => env.DB.get(env.DB.idFromName('main'))
const mainHub = () => env.AGENT_HUB.getByName(HUB_NAME)

afterEach(async () => {
  vi.restoreAllMocks()
  await runInDurableObject(mainHub(), async (_, state) => {
    for (const socket of state.getWebSockets()) {
      try { socket.close(1000, 'test cleanup') } catch { /* already closed */ }
    }
    await state.storage.deleteAlarm()
    await state.storage.deleteAll()
  })
})

function nextBinaryMessage(ws: WebSocket, timeoutMs = 2000): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket message')), timeoutMs)
    const onMessage = (event: MessageEvent) => {
      clearTimeout(timer)
      ws.removeEventListener('message', onMessage)
      if (event.data instanceof ArrayBuffer) {
        resolve(new Uint8Array(event.data))
      } else {
        reject(new Error(`Expected binary WebSocket frame, got ${typeof event.data}`))
      }
    }
    ws.addEventListener('message', onMessage)
  })
}

function waitForClose(ws: WebSocket, timeoutMs = 2000): Promise<number> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WebSocket close')), timeoutMs)
    ws.addEventListener('close', event => {
      clearTimeout(timer)
      resolve(event.code)
    }, { once: true })
  })
}

type SampleSpec = {
  hostname?: string
  osName?: string
  arch?: string
  cores?: number
  threads?: number
  memoryTotal?: number
  agentVersion?: string
  cpu?: number
  memPct?: number
  diskPct?: number
  tx?: number
  rx?: number
  loadAvg?: [number, number, number]
  uptime?: number
  includeDetails?: boolean
}

function buildCombinedDataResponse(requestId: number, spec: SampleSpec = {}): Uint8Array {
  const cpu = spec.cpu ?? 12.5
  const memPct = spec.memPct ?? 28.12
  const diskPct = spec.diskPct ?? 40.0
  const tx = spec.tx ?? 1024
  const rx = spec.rx ?? 2048
  const loadAvg = spec.loadAvg ?? [0.42, 0.35, 0.28]
  const includeDetails = spec.includeDetails ?? true

  const stats = new Map<number, unknown>([
    [0, cpu],
    [2, 16.0],
    [3, 4.5],
    [4, memPct],
    [5, 2.0],
    [9, 100.0],
    [10, 40.0],
    [11, diskPct],
    [26, [tx, rx]],
    [28, loadAvg],
    [34, new Uint8Array([10, 15, 8, 20, 5, 12, 18, 12])],
  ])
  const info = new Map<number, unknown>([
    [0, spec.hostname ?? 'test-host'],
    [3, spec.threads ?? 8],
    [5, spec.uptime ?? 123456],
    [6, cpu],
    [7, memPct],
    [8, diskPct],
    [10, spec.agentVersion ?? '0.22.0'],
    [18, tx + rx],
    [19, loadAvg],
    [20, 2],
  ])
  const combined = new Map<number, unknown>([
    [0, stats],
    [1, info],
    [2, []],
    [5, false],
    [6, new Map()],
  ])
  if (includeDetails) {
    combined.set(4, new Map<number, unknown>([
      [0, spec.hostname ?? 'test-host'],
      [1, '6.8.0-test'],
      [2, spec.cores ?? 4],
      [3, spec.threads ?? 8],
      [4, 'AMD Ryzen Test CPU'],
      [5, 0],
      [6, spec.osName ?? 'Ubuntu 24.04 LTS'],
      [7, spec.arch ?? 'amd64'],
      [9, spec.memoryTotal ?? 16_000_000_000],
    ]))
  }
  return encodeCbor(new Map<number, unknown>([
    [0, requestId],
    [1, combined],
  ]))
}

async function createTestServer(name: string, token: string) {
  const tokenHash = await sha256Hex(token)
  const created = await database(env).agentsCreateSystem(name, tokenHash)
  if (!created.ok) throw new Error(`agentsCreateSystem failed: ${created.error}`)
  return { token, tokenHash, system: created.system, publicKeySsh: created.publicKeySsh }
}

async function connectAndVerifyAgent(
  token: string,
  fingerprint: string,
  spec: SampleSpec = {},
  version = '0.22.0',
) {
  const res = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
    headers: { Upgrade: 'websocket', 'X-Token': token, 'X-Beszel': version },
  })
  expect(res.status).toBe(101)
  const ws = res.webSocket!
  ws.accept()

  const challengeRaw = await nextBinaryMessage(ws)
  const challenge = decodeCbor(challengeRaw) as Map<unknown, unknown>
  expect(challenge.get(0)).toBe(ACTION.CheckFingerprint)
  const challengeData = challenge.get(1) as Map<unknown, unknown>
  const signature = challengeData.get(0) as Uint8Array
  const challengeId = challenge.get(2) as number

  const pubKey = await database(env).agentsPublicKey()
  expect(pubKey).toBeTruthy()
  expect(await verifyEd25519(pubKey!, token, signature)).toBe(true)

  const initialGetDataPromise = nextBinaryMessage(ws)
  ws.send(encodeCbor(new Map<number, unknown>([
    [0, challengeId],
    [2, new Map<number, unknown>([
      [0, fingerprint],
      [1, spec.hostname ?? 'test-host'],
      [2, '45876'],
      [3, spec.hostname ?? 'test-host'],
    ])],
  ])))

  const dataReq = decodeCbor(await initialGetDataPromise) as Map<unknown, unknown>
  expect(dataReq.get(0)).toBe(ACTION.GetData)
  const opts = dataReq.get(1) as Map<unknown, unknown>
  expect(opts.get(0)).toBe(60_000)
  expect(opts.get(1)).toBe(true)
  const dataReqId = dataReq.get(2) as number

  const reportBytes = buildCombinedDataResponse(dataReqId, spec)
  ws.send(reportBytes)

  return { ws, signature, reportBytes }
}

async function waitForStatus(systemId: number, check: (status: Awaited<ReturnType<ReturnType<typeof mainHub>['systemStatus']>>) => boolean) {
  const hub = mainHub()
  let status = await hub.systemStatus(systemId)
  for (let i = 0; i < 40 && !check(status); i++) {
    await new Promise(r => setTimeout(r, 25))
    status = await hub.systemStatus(systemId)
  }
  return status
}

async function waitForReportCount(systemId: number, count: number) {
  return waitForStatus(systemId, status => status.reportCount >= count)
}

describe('agents CBOR codec', () => {
  it('round-trips integer map keys, byte strings, floats, booleans, null, and large uint64s', () => {
    const input = new Map<number, unknown>([
      [0, 1],
      [1, new Uint8Array([1, 2, 3, 255])],
      [2, 'beszel-test'],
      [3, 3.14],
      [4, true],
      [5, null],
      [6, 18446744073709551000n],
      [7, [0, 23, 24, 255, 256, 65535, 65536]],
    ])
    const decoded = decodeCbor(encodeCbor(input)) as Map<unknown, unknown>
    expect(decoded).toBeInstanceOf(Map)
    expect(decoded.get(0)).toBe(1)
    expect(decoded.get(1)).toEqual(new Uint8Array([1, 2, 3, 255]))
    expect(decoded.get(2)).toBe('beszel-test')
    expect(decoded.get(3)).toBe(3.14)
    expect(decoded.get(4)).toBe(true)
    expect(decoded.get(5)).toBeNull()
    expect(decoded.get(6)).toBe(18446744073709551000n)
    expect(decoded.get(7)).toEqual([0, 23, 24, 255, 256, 65535, 65536])
  })

  it('decodes float16 values emitted by fxamacker/cbor shortest float encoding', () => {
    expect(decodeCbor(new Uint8Array([0xf9, 0x3e, 0x00]))).toBe(1.5)
    expect(decodeCbor(new Uint8Array([0xf9, 0x00, 0x00]))).toBe(0)
  })
})

describe('agents Ed25519 crypto', () => {
  it('generates an OpenSSH ssh-ed25519 keypair and signs/verifies raw 64-byte signatures', async () => {
    const pair = await generateHubEd25519Keypair()
    expect(pair.publicKeySsh.startsWith('ssh-ed25519 ')).toBe(true)
    const token = 'pantaw-crypto-token-123456'
    const sig = await signEd25519(pair.privateKeyPkcs8, token)
    expect(sig.byteLength).toBe(64)
    expect(await verifyEd25519(pair.publicKeySsh, token, sig)).toBe(true)
    expect(await verifyEd25519(pair.publicKeySsh, 'wrong-token', sig)).toBe(false)
  })
})

describe('TC-03: hub private key encryption & SETTINGS_KEY enforcement', () => {
  it('encrypts the stored hub private key with SETTINGS_KEY and never exposes it via RPC', async () => {
    const { system, token, tokenHash, publicKeySsh } = await createTestServer('Server A', 'tok-tc03-001')

    const rawRow = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ private_key_encrypted: string; public_key_ssh: string }>(
        'SELECT private_key_encrypted, public_key_ssh FROM agents_hub_keys WHERE id = 1',
      ).toArray()[0]!,
    )
    expect(rawRow.private_key_encrypted.startsWith('v1:')).toBe(true)
    expect(rawRow.public_key_ssh).toBe(publicKeySsh)

    // Stored ciphertext cannot be decrypted without the right SETTINGS_KEY and AAD.
    await expect(decryptSecret('', HUB_KEY_AAD, rawRow.private_key_encrypted)).rejects.toThrow()
    await expect(decryptSecret('0'.repeat(64), HUB_KEY_AAD, rawRow.private_key_encrypted)).rejects.toThrow()
    await expect(decryptSecret(env.SETTINGS_KEY, 'wrong.aad', rawRow.private_key_encrypted)).rejects.toThrow()

    const decrypted = await decryptSecret(env.SETTINGS_KEY, HUB_KEY_AAD, rawRow.private_key_encrypted)
    const rawKeyBytes = base64ToBytes(decrypted)
    expect(rawKeyBytes.byteLength).toBeGreaterThan(32)

    // Ciphertext itself is not a valid Ed25519 PKCS#8 key.
    await expect(crypto.subtle.importKey(
      'pkcs8',
      new TextEncoder().encode(rawRow.private_key_encrypted),
      { name: 'Ed25519' },
      false,
      ['sign'],
    )).rejects.toThrow()

    // No RPC response exposes the encrypted or plaintext private key.
    const responses = [
      await database(env).agentsPublicKey(),
      await database(env).agentsListSystems(),
      await database(env).agentsFindSystemByTokenHash(tokenHash),
      await database(env).agentsFindSystemById(system.id),
      await database(env).agentsSignToken(token),
    ]
    const serialized = JSON.stringify(responses)
    expect(serialized).not.toContain(rawRow.private_key_encrypted)
    expect(serialized).not.toContain(decrypted)
    expect(serialized).not.toContain('private_key')
    expect(serialized).not.toContain('privateKey')

    // Signing fails cleanly without exposing key material when SETTINGS_KEY is missing or wrong.
    const signMissing = await runInDurableObject(mainDb(), (_, state) =>
      signToken(state.storage.sql, { SETTINGS_KEY: '' }, token),
    )
    expect(signMissing).toEqual({ ok: false, error: 'key_missing' })

    const signWrong = await runInDurableObject(mainDb(), (_, state) =>
      signToken(state.storage.sql, { SETTINGS_KEY: 'f'.repeat(64) }, token),
    )
    expect(signWrong).toEqual({ ok: false, error: 'decrypt_failed' })
  })

  it('refuses to create the hub key or add a server without a usable SETTINGS_KEY', async () => {
    const tokenHash = await sha256Hex('tok-tc03-nokey')

    for (const badKey of [undefined, '', 'short', 'g'.repeat(64)]) {
      const keyResult = await runInDurableObject(mainDb(), (_, state) =>
        ensureHubKey(state.storage, { SETTINGS_KEY: badKey }),
      )
      expect(keyResult).toEqual({ ok: false, error: HUB_KEY_MISSING_ERROR })

      const sysResult = await runInDurableObject(mainDb(), (_, state) =>
        createSystem(state.storage, { SETTINGS_KEY: badKey }, 'Blocked Server', tokenHash),
      )
      expect(sysResult).toEqual({ ok: false, error: HUB_KEY_MISSING_ERROR, status: 503 })
    }

    // Neither table received any row.
    const counts = await runInDurableObject(mainDb(), (_, state) => ({
      keys: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_hub_keys').toArray()[0]!.c,
      systems: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_systems').toArray()[0]!.c,
    }))
    expect(counts).toEqual({ keys: 0, systems: 0 })
  })

  it('keeps the spike migration in place and applies agents_0002_systems cleanly', async () => {
    const names = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ name: string }>('SELECT name FROM _migrations WHERE name LIKE ?', 'agents_%').toArray().map(r => r.name),
    )
    expect(names).toEqual(['agents_0001_spike', 'agents_0002_systems', 'agents_0003_history', 'agents_0004_alert_state'])
  })
})

describe('TC-04: handshake validation and 30 s silent agent timeout', () => {
  it('refuses missing/oversized token, unknown token, bad version, and non-upgrade requests', async () => {
    expect((await SELF.fetch('https://pantaw.local/api/beszel/agent-connect')).status).toBe(400)

    const longToken = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': 'x'.repeat(65), 'X-Beszel': '0.22.0' },
    })
    expect(longToken.status).toBe(400)

    const wrongToken = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': 'nope', 'X-Beszel': '0.22.0' },
    })
    expect(wrongToken.status).toBe(401)
    expect(await wrongToken.text()).toBe('Invalid token')

    const { token } = await createTestServer('TC04 Host', 'tok-tc04-valid')

    const badVersion = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': token, 'X-Beszel': 'not-a-semver' },
    })
    expect(badVersion.status).toBe(401)
    expect(await badVersion.text()).toBe('Invalid agent version')

    const noUpgrade = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { 'X-Token': token, 'X-Beszel': '0.22.0' },
    })
    expect(noUpgrade.status).toBe(426)
  })

  it('closes a silent agent after 30 seconds without affecting a verified agent', async () => {
    const verifiedSrv = await createTestServer('Verified Host', 'tok-tc04-verified')
    const silentSrv = await createTestServer('Silent Host', 'tok-tc04-silent')

    const verified = await connectAndVerifyAgent(verifiedSrv.token, 'fp-verified', { hostname: 'verified-host' })
    await waitForReportCount(verifiedSrv.system.id, 1)

    const silentRes = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': silentSrv.token, 'X-Beszel': '0.22.0' },
    })
    expect(silentRes.status).toBe(101)
    const silentWs = silentRes.webSocket!
    silentWs.accept()
    // Receive challenge and stay silent.
    await nextBinaryMessage(silentWs)

    const silentStatus = await mainHub().systemStatus(silentSrv.system.id)
    expect(silentStatus.connected).toBe(true)
    expect(silentStatus.verified).toBe(false)
    expect(silentStatus.nextAlarmAt).toBeTruthy()
    const handshakeDelta = new Date(silentStatus.nextAlarmAt!).getTime() - Date.now()
    expect(handshakeDelta).toBeGreaterThan(0)
    expect(handshakeDelta).toBeLessThanOrEqual(HANDSHAKE_TIMEOUT_MS + 1000)

    const silentClosed = waitForClose(silentWs)
    let verifiedPolledEarly = false
    verified.ws.addEventListener('message', () => { verifiedPolledEarly = true })

    // Simulate 31 seconds elapsed for the silent socket only.
    await runInDurableObject(mainHub(), async (instance, state) => {
      const sock = state.getWebSockets(serverTag(silentSrv.system.id))[0]!
      const att = sock.deserializeAttachment() as { ca: number }
      sock.serializeAttachment({ ...att, ca: Date.now() - (HANDSHAKE_TIMEOUT_MS + 1000) })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    expect(await silentClosed).toBe(CLOSE.handshakeTimeout)
    expect((await mainHub().systemStatus(silentSrv.system.id)).connected).toBe(false)
    expect((await mainHub().systemStatus(verifiedSrv.system.id)).connected).toBe(true)
    await new Promise(r => setTimeout(r, 30))
    expect(verifiedPolledEarly).toBe(false)

    // Verified agent stays pending; database row for silent host stays pending.
    expect((await database(env).agentsFindSystemById(silentSrv.system.id))?.status).toBe('pending')

    verified.ws.close(1000, 'done')
  })
})

describe('TC-05: valid agent activation, system facts, fingerprint pinning, and replacement', () => {
  it('marks a valid agent as up with system facts, refuses changed fingerprint until reset, and replaces old socket', async () => {
    const srv = await createTestServer('Prod 1', 'tok-tc05-001')

    const first = await connectAndVerifyAgent(srv.token, 'fp-original-001', {
      hostname: 'prod-1.internal',
      osName: 'Debian 12',
      arch: 'arm64',
      cores: 4,
      threads: 4,
      memoryTotal: 8_589_934_592,
      agentVersion: '0.22.0',
    })
    const status = await waitForStatus(srv.system.id, s => s.reportCount >= 1 && s.factsSynced)
    expect(status.connected).toBe(true)
    expect(status.verified).toBe(true)
    expect(status.factsSynced).toBe(true)
    expect(status.fingerprint).toBe('fp-original-001')

    const row = await database(env).agentsFindSystemById(srv.system.id)
    expect(row).toMatchObject({
      status: 'up',
      fingerprint: 'fp-original-001',
      hostname: 'prod-1.internal',
      os_name: 'Debian 12',
      arch: 'arm64',
      cores: 4,
      threads: 4,
      memory_total: 8_589_934_592,
      agent_version: '0.22.0',
      down_since: null,
    })
    expect(row?.last_seen_at).toBeTruthy()

    // Second connection with the same token replaces the first socket.
    const firstClosed = waitForClose(first.ws)
    const second = await connectAndVerifyAgent(srv.token, 'fp-original-001', {
      hostname: 'prod-1.internal',
      includeDetails: false,
    })
    expect(await firstClosed).toBe(CLOSE.replaced)
    await waitForReportCount(srv.system.id, 1)

    // Impostor with a different fingerprint is refused (4003) and pinned fingerprint stays intact.
    const secondClosed = waitForClose(second.ws)
    const impostorRes = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': srv.token, 'X-Beszel': '0.22.0' },
    })
    expect(impostorRes.status).toBe(101)
    const impostorWs = impostorRes.webSocket!
    impostorWs.accept()
    const impostorClosed = waitForClose(impostorWs)
    const impostorChallenge = decodeCbor(await nextBinaryMessage(impostorWs)) as Map<unknown, unknown>
    impostorWs.send(encodeCbor(new Map<number, unknown>([
      [0, impostorChallenge.get(2) as number],
      [2, new Map<number, unknown>([[0, 'fp-impostor-999']])],
    ])))
    expect(await secondClosed).toBe(CLOSE.replaced)
    expect(await impostorClosed).toBe(CLOSE.fingerprintMismatch)
    expect((await database(env).agentsFindSystemById(srv.system.id))?.fingerprint).toBe('fp-original-001')

    // After resetting the fingerprint, the new fingerprint is accepted and pinned.
    expect(await database(env).agentsResetFingerprint(srv.system.id)).toEqual({ ok: true })
    const moved = await connectAndVerifyAgent(srv.token, 'fp-new-server-002', {
      hostname: 'prod-1-new.internal',
      osName: 'Ubuntu 24.04 LTS',
      arch: 'amd64',
      cores: 8,
      threads: 16,
      memoryTotal: 34_359_738_368,
    })
    await waitForStatus(srv.system.id, s => s.reportCount >= 1 && s.factsSynced)
    const movedRow = await database(env).agentsFindSystemById(srv.system.id)
    expect(movedRow?.fingerprint).toBe('fp-new-server-002')
    expect(movedRow?.hostname).toBe('prod-1-new.internal')
    expect(movedRow?.cores).toBe(8)
    expect(movedRow?.status).toBe('up')

    moved.ws.close(1000, 'done')
  })
})

describe('TC-06: single alarm polls multiple agents with zero Db writes per poll', () => {
  it('polls all connected agents from one alarm, isolates each summary, and writes nothing to Db', async () => {
    const servers = [
      { ...(await createTestServer('Node A', 'tok-tc06-a')), fp: 'fp-a', host: 'node-a', cpu: 11.1, mem: 22.2, tx: 100, rx: 200 },
      { ...(await createTestServer('Node B', 'tok-tc06-b')), fp: 'fp-b', host: 'node-b', cpu: 33.3, mem: 44.4, tx: 300, rx: 400 },
      { ...(await createTestServer('Node C', 'tok-tc06-c')), fp: 'fp-c', host: 'node-c', cpu: 55.5, mem: 66.6, tx: 500, rx: 600 },
    ]

    const conns = await Promise.all(servers.map(s =>
      connectAndVerifyAgent(s.token, s.fp, {
        hostname: s.host,
        cpu: s.cpu,
        memPct: s.mem,
        tx: s.tx,
        rx: s.rx,
      }),
    ))

    for (const s of servers) {
      const st = await waitForStatus(s.system.id, st => st.reportCount >= 1 && st.factsSynced)
      expect(st.factsSynced).toBe(true)
    }

    const beforeRows = await database(env).agentsListSystems()

    // Install triggers that fail loudly if any poll triggers a write to Db tables.
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(`
        CREATE TRIGGER fail_systems_update BEFORE UPDATE ON agents_systems
        BEGIN SELECT RAISE(ABORT, 'Db write during poll: agents_systems UPDATE'); END;
        CREATE TRIGGER fail_systems_insert BEFORE INSERT ON agents_systems
        BEGIN SELECT RAISE(ABORT, 'Db write during poll: agents_systems INSERT'); END;
        CREATE TRIGGER fail_keys_update BEFORE UPDATE ON agents_hub_keys
        BEGIN SELECT RAISE(ABORT, 'Db write during poll: agents_hub_keys UPDATE'); END;
      `)
    })

    // Register message listeners before triggering the single alarm.
    const pollPromises = conns.map(c => nextBinaryMessage(c.ws))
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())

    const pollFrames = await Promise.all(pollPromises)
    pollFrames.forEach((raw, idx) => {
      const req = decodeCbor(raw) as Map<unknown, unknown>
      expect(req.get(0)).toBe(ACTION.GetData)
      const id = req.get(2) as number
      const s = servers[idx]!
      conns[idx]!.ws.send(buildCombinedDataResponse(id, {
        hostname: s.host,
        cpu: s.cpu + 10,
        memPct: s.mem + 5,
        tx: s.tx + 50,
        rx: s.rx + 50,
        includeDetails: false,
      }))
    })

    // Verify each server received its own isolated update.
    for (const s of servers) {
      const st = await waitForReportCount(s.system.id, 2)
      expect(st.reportCount).toBe(2)
      expect(st.summary?.hostname).toBe(s.host)
      expect(st.summary?.cpu).toBeCloseTo(s.cpu + 10, 2)
      expect(st.summary?.mem).toBeCloseTo(s.mem + 5, 2)
      expect(st.summary?.bw).toEqual([s.tx + 50, s.rx + 50])
      expect(st.bucket?.n).toBe(2)
      expect(st.bucket?.cpu).toBeCloseTo(s.cpu * 2 + 10, 2)
    }

    // Db tables remained completely untouched.
    const afterRows = await database(env).agentsListSystems()
    expect(afterRows).toEqual(beforeRows)

    const statuses = await mainHub().listStatuses()
    expect(statuses).toHaveLength(3)
    for (const c of conns) c.ws.close(1000, 'done')
  })
})

describe('TC-08: summary and running 10-minute bucket sums survive hibernation in socket attachment', () => {
  it('stores compact summary + bucket sums inside the attachment (< 2 KiB) with zero instance state', async () => {
    const srv = await createTestServer('Hibernation Host', 'tok-tc08-001')
    const conn = await connectAndVerifyAgent(srv.token, 'fp-hib-001', {
      hostname: 'very-long-hostname-for-attachment-size-check.internal.example.com',
      osName: 'Ubuntu 24.04.2 LTS (Noble Numbat) x86_64',
      arch: 'amd64',
      cpu: 10.25,
      memPct: 30.5,
      diskPct: 50.0,
      tx: 1200,
      rx: 2400,
      loadAvg: [0.5, 0.4, 0.3],
    })
    const first = await waitForReportCount(srv.system.id, 1)
    expect(first.attachmentBytes).toBeLessThan(MAX_ATTACHMENT_BYTES)
    expect(first.attachmentBytes).toBeLessThan(2048)

    // Send a second sample via hub alarm.
    const pollPromise = nextBinaryMessage(conn.ws)
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    const req = decodeCbor(await pollPromise) as Map<unknown, unknown>
    conn.ws.send(buildCombinedDataResponse(req.get(2) as number, {
      hostname: 'very-long-hostname-for-attachment-size-check.internal.example.com',
      osName: 'Ubuntu 24.04.2 LTS (Noble Numbat) x86_64',
      cpu: 20.75,
      memPct: 40.25,
      diskPct: 52.0,
      tx: 800,
      rx: 1600,
      loadAvg: [1.5, 0.8, 0.6],
    }))

    const second = await waitForReportCount(srv.system.id, 2)
    expect(second.attachmentBytes).toBeLessThan(MAX_ATTACHMENT_BYTES)
    expect(second.summary?.cpu).toBe(20.75)
    expect(second.summary?.mem).toBe(40.25)
    expect(second.summary?.bw).toEqual([800, 1600])
    expect(second.bucket).toMatchObject({
      n: 2,
      cpu: 31,
      mem: 70.75,
      dsk: 102,
      tx: 2000,
      rx: 4000,
      ld: 2,
    })

    // Confirm socket tags and attachment hold everything (no cached data fields on AgentHub;
    // only the cold-start `reconciled` flag and empty transient `containerWaiters` map exist).
    const inspected = await runInDurableObject(mainHub(), (instance, state) => {
      const sockets = state.getWebSockets(AGENT_TAG)
      const tags = state.getTags(sockets[0]!)
      const att = sockets[0]!.deserializeAttachment() as Record<string, unknown>
      const rec = instance as unknown as Record<string, unknown>
      const keys = Object.keys(rec).filter(k => k !== 'ctx' && k !== 'env').sort()
      const waitersSize = (rec.containerWaiters as Map<string, unknown>).size
      return { socketCount: sockets.length, tags, att, ownDataKeys: keys, waitersSize }
    })
    expect(inspected.socketCount).toBe(1)
    expect(inspected.tags).toEqual([AGENT_TAG, serverTag(srv.system.id)])
    expect(inspected.ownDataKeys).toEqual(['containerWaiters', 'reconciled'])
    expect(inspected.waitersSize).toBe(0)
    expect(inspected.att.sum).toEqual(second.summary)
    expect(inspected.att.bkt).toEqual(second.bucket)

    conn.ws.close(1000, 'done')
  })

  it('starts a new bucket when crossing a 10-minute boundary', () => {
    const t0 = Date.UTC(2027, 0, 1, 10, 5, 0)
    const t1 = t0 + 60_000
    const tNext = t0 + BUCKET_SECONDS * 1000
    const sample: DecodedCombinedData = {
      stats: {
        cpu: 15, memGb: 8, memUsedGb: 2, memPct: 25, memBuffCacheGb: 1,
        diskTotalGb: 100, diskUsedGb: 40, diskPct: 40, bandwidth: [100, 200], loadAvg: [0.5, 0.4, 0.3],
        extraFsCount: 0, gpuCount: 0, networkInterfacesCount: 0,
      },
      info: { uptime: 100, cpu: 15, memPct: 25, diskPct: 40, agentVersion: '0.22.0', bandwidthBytes: 300, loadAvg: [0.5, 0.4, 0.3] },
      containers: [],
      systemdServices: [],
      monitorsCount: 0,
      proxmoxCount: 0,
    }

    const b1 = addSampleToBucket(null, sample, t0)
    expect(b1).toEqual({ b: bucketStart(t0), n: 1, cpu: 15, mem: 25, dsk: 40, tx: 100, rx: 200, ld: 0.5 })
    const b2 = addSampleToBucket(b1, sample, t1)
    expect(b2).toEqual({ b: bucketStart(t0), n: 2, cpu: 30, mem: 50, dsk: 80, tx: 200, rx: 400, ld: 1 })
    const b3 = addSampleToBucket(b2, sample, tNext)
    expect(b3).toEqual({ b: bucketStart(tNext), n: 1, cpu: 15, mem: 25, dsk: 40, tx: 100, rx: 200, ld: 0.5 })
  })
})

describe('TC-01: admin-only access for Pantaw APIs', () => {
  it('denies anonymous and member callers on every /api/admin/servers route', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin()
    const memberCookie = await accountSession(adminCookie, 'pegawai', 'member')

    const createdRes = await call('/api/admin/servers', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'Private Node' },
    })
    expect(createdRes.status).toBe(201)
    const { server } = await createdRes.json<ServerCredentialsResponse>()

    const endpoints: Array<[string, string, unknown?]> = [
      ['GET', '/api/admin/servers'],
      ['POST', '/api/admin/servers', { name: 'Blocked' }],
      ['PATCH', `/api/admin/servers/${server.id}`, { name: 'Hacked' }],
      ['POST', `/api/admin/servers/${server.id}/token`],
      ['POST', `/api/admin/servers/${server.id}/reset-fingerprint`],
      ['DELETE', `/api/admin/servers/${server.id}`],
    ]

    for (const [method, path, body] of endpoints) {
      const anon = await call(path, { method, body })
      expect(anon.status, `anon ${method} ${path}`).toBe(401)
      const member = await call(path, { method, body, cookie: memberCookie })
      expect(member.status, `member ${method} ${path}`).toBe(403)
    }

    // Anonymous /admin/servers redirects to /login (no Pantaw SPA payload).
    const anonPage = await call('/admin/servers', { headers: { Accept: 'text/html' } })
    expect(anonPage.status).toBe(302)
    expect(anonPage.headers.get('location')).toMatch(/^\/login/)
  })
})

describe('TC-02: server management, token-once, name rules, 100-server limit, and instructions', () => {
  it('returns the token once, stores only its hash, enforces name rules and 100-server cap', async () => {
    const { cookie } = await bootstrapAdmin()

    // Empty name
    const emptyRes = await call('/api/admin/servers', { method: 'POST', cookie, body: { name: '   ' } })
    expect(emptyRes.status).toBe(400)
    expect(await emptyRes.json()).toEqual({ error: SERVER_ERRORS.emptyName })

    // Create valid server
    const addRes = await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Web Prod' } })
    expect(addRes.status).toBe(201)
    const created = await addRes.json<ServerCredentialsResponse>()
    expect(created.token.length).toBeGreaterThanOrEqual(32)
    expect(created.token.length).toBeLessThanOrEqual(64)
    expect(created.publicKeySsh.startsWith('ssh-ed25519 ')).toBe(true)
    expect(created.hubUrl).toBe('http://example.com')
    expect(created.server.status).toBe('pending')
    expect(created.server.has_fingerprint).toBe(false)

    // Only SHA-256 hash is stored in DB, never the raw token.
    const row = await database(env).agentsFindSystemById(created.server.id)
    expect(row?.token_hash).toBe(await sha256Hex(created.token))
    expect(row?.token_hash).not.toBe(created.token)

    // List never exposes raw token, token_hash, or private key.
    const listRes = await call('/api/admin/servers', { cookie })
    expect(listRes.status).toBe(200)
    const listText = await listRes.text()
    expect(listText).not.toContain(created.token)
    expect(listText).not.toContain(row!.token_hash)
    expect(listText).not.toContain('private_key')
    const list = JSON.parse(listText) as ServerListResponse
    expect(list.servers).toHaveLength(1)

    // Duplicate name (case-insensitive)
    const dupRes = await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'web prod' } })
    expect(dupRes.status).toBe(409)
    expect(await dupRes.json()).toEqual({ error: SERVER_ERRORS.nameTaken })

    // Rename rules
    const badRename = await call(`/api/admin/servers/${created.server.id}`, { method: 'PATCH', cookie, body: { name: '' } })
    expect(badRename.status).toBe(400)
    expect(await badRename.json()).toEqual({ error: SERVER_ERRORS.emptyName })

    const selfRename = await call(`/api/admin/servers/${created.server.id}`, { method: 'PATCH', cookie, body: { name: 'WEB PROD' } })
    expect(selfRename.status).toBe(200)
    expect((await selfRename.json<{ server: { name: string } }>()).server.name).toBe('WEB PROD')

    const missingRename = await call('/api/admin/servers/99999', { method: 'PATCH', cookie, body: { name: 'Ghost' } })
    expect(missingRename.status).toBe(404)
    expect(await missingRename.json()).toEqual({ error: SERVER_ERRORS.notFound })

    // Seed up to 100 servers, verify 101st is refused.
    await runInDurableObject(mainDb(), (_, state) => {
      const now = new Date().toISOString()
      for (let i = 2; i <= MAX_SYSTEMS; i++) {
        state.storage.sql.exec(
          `INSERT INTO agents_systems (name, token_hash, status, created_at) VALUES (?, ?, 'pending', ?)`,
          `Node ${i}`,
          `seed-hash-${i}`,
          now,
        )
      }
    })
    const overLimit = await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Node 101' } })
    expect(overLimit.status).toBe(409)
    expect(await overLimit.json()).toEqual({ error: SERVER_ERRORS.limitReached })

    // Verify generated instructions match Beszel official flags.
    const script = installScriptCommand({
      hubUrl: created.hubUrl,
      publicKeySsh: created.publicKeySsh,
      token: created.token,
    })
    expect(script).toContain('https://get.beszel.dev')
    expect(script).toContain('-p 45876')
    expect(script).toContain(`-k "${created.publicKeySsh}"`)
    expect(script).toContain(`-t "${created.token}"`)
    expect(script).toContain(`-url "${created.hubUrl}"`)

    const compose = dockerComposeYaml({
      hubUrl: created.hubUrl,
      publicKeySsh: created.publicKeySsh,
      token: created.token,
    })
    expect(compose).toContain('image: henrygd/beszel-agent')
    expect(compose).toContain('network_mode: host')
    expect(compose).toContain('LISTEN: 45876')
    expect(compose).toContain(`KEY: '${created.publicKeySsh}'`)
    expect(compose).toContain(`TOKEN: ${created.token}`)
    expect(compose).toContain(`HUB_URL: ${created.hubUrl}`)
  })

  it('disconnects agent and clears fingerprint on token rotation, supports admin fingerprint reset, and deletes cleanly', async () => {
    const { cookie } = await bootstrapAdmin()
    const addRes = await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'App 1' } })
    const created = await addRes.json<ServerCredentialsResponse>()

    const conn = await connectAndVerifyAgent(created.token, 'fp-initial', { hostname: 'app-1' })
    await waitForStatus(created.server.id, s => s.reportCount >= 1 && s.factsSynced)

    // Admin fingerprint reset allows a new fingerprint with the same token.
    const resetRes = await call(`/api/admin/servers/${created.server.id}/reset-fingerprint`, { method: 'POST', cookie })
    expect(resetRes.status).toBe(200)
    expect((await database(env).agentsFindSystemById(created.server.id))?.fingerprint).toBeNull()

    // Rotate token disconnects active agent, invalidates old token, clears fingerprint, resets status to pending.
    const closedOnRotate = waitForClose(conn.ws)
    const rotateRes = await call(`/api/admin/servers/${created.server.id}/token`, { method: 'POST', cookie })
    expect(rotateRes.status).toBe(200)
    const rotated = await rotateRes.json<ServerCredentialsResponse>()
    expect(rotated.token).not.toBe(created.token)
    expect(rotated.server.status).toBe('pending')
    expect(rotated.server.has_fingerprint).toBe(false)
    expect(await closedOnRotate).toBe(CLOSE.disconnected)

    const oldRejected = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': created.token, 'X-Beszel': '0.22.0' },
    })
    expect(oldRejected.status).toBe(401)

    // New token connects cleanly.
    const conn2 = await connectAndVerifyAgent(rotated.token, 'fp-after-rotate', { hostname: 'app-1' })
    await waitForStatus(created.server.id, s => s.reportCount >= 1 && s.factsSynced)

    // Delete disconnects agent and removes server.
    const closedOnDelete = waitForClose(conn2.ws)
    const delRes = await call(`/api/admin/servers/${created.server.id}`, { method: 'DELETE', cookie })
    expect(delRes.status).toBe(200)
    expect(await closedOnDelete).toBe(CLOSE.disconnected)
    expect(await database(env).agentsFindSystemById(created.server.id)).toBeNull()

    const delAgain = await call(`/api/admin/servers/${created.server.id}`, { method: 'DELETE', cookie })
    expect(delAgain.status).toBe(404)
    expect(await delAgain.json()).toEqual({ error: SERVER_ERRORS.notFound })
  })
})

describe('Phase 2 down/up status detection in AgentHub alarm', () => {
  it('keeps alarm alive after disconnect, marks server down after 3 minutes, and marks it up again on reconnect', async () => {
    const srv = await createTestServer('Flaky Node', 'tok-down-up-001')
    const pendingSrv = await createTestServer('Never Connected', 'tok-pending-001')

    const conn = await connectAndVerifyAgent(srv.token, 'fp-flaky', { hostname: 'flaky-host' })
    await waitForStatus(srv.system.id, s => s.reportCount >= 1 && s.factsSynced)
    expect((await database(env).agentsFindSystemById(srv.system.id))?.status).toBe('up')

    // Disconnect cleanly: alarm must remain scheduled even with 0 open sockets.
    const closed = waitForClose(conn.ws)
    conn.ws.close(1000, 'network drop')
    await closed
    await new Promise(r => setTimeout(r, 30))

    const alarmAfterClose = await runInDurableObject(mainHub(), async (_, state) => ({
      sockets: state.getWebSockets(AGENT_TAG).length,
      alarm: await state.storage.getAlarm(),
      pending: await state.storage.get<Record<string, { ls: number; due: number }>>('pendingDown'),
    }))
    expect(alarmAfterClose.alarm).toBeTruthy()
    expect(Object.keys(alarmAfterClose.pending ?? {})).toEqual([String(srv.system.id)])

    // Before 3 minutes elapse, alarm keeps server up.
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    expect((await database(env).agentsFindSystemById(srv.system.id))?.status).toBe('up')
    expect((await database(env).agentsFindSystemById(srv.system.id))?.down_since).toBeNull()

    // Simulate 3 minutes + 1 s after a specific last report (newer than handshake time).
    const lastReportMs = Date.now() - DOWN_AFTER_MS - 1000
    const lastReportIso = new Date(lastReportMs).toISOString()
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(
        'UPDATE agents_systems SET last_seen_at = ? WHERE id = ?',
        new Date(lastReportMs - 120_000).toISOString(),
        srv.system.id,
      )
    })
    await runInDurableObject(mainHub(), async (instance, state) => {
      await state.storage.put('pendingDown', { [String(srv.system.id)]: { ls: lastReportMs, due: lastReportMs + DOWN_AFTER_MS } })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    const downRow = await database(env).agentsFindSystemById(srv.system.id)
    expect(downRow?.status).toBe('down')
    expect(downRow?.down_since).toBeTruthy()
    // last_seen_at reflects the last report time, not the older handshake time or down_since.
    expect(downRow?.last_seen_at).toBe(lastReportIso)
    expect(downRow?.last_seen_at).not.toBe(downRow?.down_since)
    // Never-connected server stays pending forever.
    expect((await database(env).agentsFindSystemById(pendingSrv.system.id))?.status).toBe('pending')

    // The disconnected agent's partial bucket is staged in pendingBuckets, so the alarm stays armed for the boundary flush.
    const alarmAfterDown = await runInDurableObject(mainHub(), async (_, state) => ({
      alarm: await state.storage.getAlarm(),
      pendingBuckets: await state.storage.get<Record<string, unknown>>('pendingBuckets'),
    }))
    expect(alarmAfterDown.alarm).toBeTruthy()
    expect(Object.keys(alarmAfterDown.pendingBuckets ?? {})).toHaveLength(1)

    // Reconnect brings the server back up and clears down_since.
    const back = await connectAndVerifyAgent(srv.token, 'fp-flaky', { hostname: 'flaky-host' })
    await waitForStatus(srv.system.id, s => s.reportCount >= 1)
    const upRow = await database(env).agentsFindSystemById(srv.system.id)
    expect(upRow?.status).toBe('up')
    expect(upRow?.down_since).toBeNull()
    back.ws.close(1000, 'done')
  })

  it('reconciles orphaned up servers when a socket vanishes without a close handshake (deploy/eviction)', async () => {
    const srv = await createTestServer('Evicted Node', 'tok-evicted-001')
    const conn = await connectAndVerifyAgent(srv.token, 'fp-evicted', { hostname: 'evicted-host' })
    await waitForStatus(srv.system.id, s => s.reportCount >= 1 && s.factsSynced)
    const handshakeSeenAt = (await database(env).agentsFindSystemById(srv.system.id))!.last_seen_at!

    // Simulate DO restart/eviction where the socket vanished without firing webSocketClose/webSocketError,
    // leaving pendingDown empty and reconciled=false while Db still has status='up'.
    await runInDurableObject(mainHub(), async (instance, state) => {
      const sock = state.getWebSockets(serverTag(srv.system.id))[0]!
      const att = sock.deserializeAttachment() as Record<string, unknown>
      sock.serializeAttachment({ ...att, end: true })
      await state.storage.delete('pendingDown')
      await state.storage.deleteAlarm()
      ;(instance as unknown as { reconciled: boolean }).reconciled = false
      // First wake via listStatuses() (e.g. admin opening /admin/servers) must re-arm the alarm.
      await (instance as unknown as { listStatuses: () => Promise<unknown> }).listStatuses()
    })

    const afterReconcile = await runInDurableObject(mainHub(), async (_, state) => ({
      alarm: await state.storage.getAlarm(),
      pending: await state.storage.get<Record<string, { ls: number; due: number }>>('pendingDown'),
    }))
    expect(afterReconcile.alarm).toBeTruthy()
    expect(afterReconcile.pending?.[String(srv.system.id)]).toBeTruthy()

    // Still up immediately after discovery (grace window prevents false downs after normal deploys).
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    expect((await database(env).agentsFindSystemById(srv.system.id))?.status).toBe('up')

    // After the 3-minute grace window expires, alarm marks it down while preserving last_seen_at.
    await runInDurableObject(mainHub(), async (instance, state) => {
      const pending = await state.storage.get<Record<string, { ls: number; due: number }>>('pendingDown')
      const entry = pending![String(srv.system.id)]!
      await state.storage.put('pendingDown', { [String(srv.system.id)]: { ls: entry.ls, due: Date.now() - 1000 } })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    const downRow = await database(env).agentsFindSystemById(srv.system.id)
    expect(downRow?.status).toBe('down')
    expect(downRow?.down_since).toBeTruthy()
    expect(downRow?.last_seen_at).toBe(handshakeSeenAt)
    expect(await runInDurableObject(mainHub(), (_, state) => state.storage.getAlarm())).toBeNull()

    // Test cold-start alarm discovery when no alarm existed yet was already set before eviction.
    await database(env).agentsMarkSystemUp(srv.system.id, handshakeSeenAt)
    await runInDurableObject(mainHub(), async (instance, state) => {
      await state.storage.delete('pendingDown')
      ;(instance as unknown as { reconciled: boolean }).reconciled = false
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })
    const rearmed = await runInDurableObject(mainHub(), async (_, state) => ({
      alarm: await state.storage.getAlarm(),
      pending: await state.storage.get<Record<string, { ls: number; due: number }>>('pendingDown'),
    }))
    expect(rearmed.alarm).toBeTruthy()
    expect(rearmed.pending?.[String(srv.system.id)]).toBeTruthy()

    conn.ws.close(1000, 'cleanup')
  })

  it('marks a connected-but-silent agent down after 3 minutes with last_seen_at set to last report, then up when it reports', async () => {
    const srv = await createTestServer('Silent Up Node', 'tok-silent-up-001')
    const conn = await connectAndVerifyAgent(srv.token, 'fp-silent-up', { hostname: 'silent-up-host' })
    await waitForStatus(srv.system.id, s => s.reportCount >= 1 && s.factsSynced)

    // Record an older handshake time in Db, and a newer last report time in the socket attachment.
    const lastReportMs = Date.now() - DOWN_AFTER_MS - 1000
    const lastReportIso = new Date(lastReportMs).toISOString()
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(
        'UPDATE agents_systems SET last_seen_at = ? WHERE id = ?',
        new Date(lastReportMs - 120_000).toISOString(),
        srv.system.id,
      )
    })

    // Simulate 3 min + 1 s since the last report while keeping the WebSocket open.
    const pollPromise = nextBinaryMessage(conn.ws)
    await runInDurableObject(mainHub(), async (instance, state) => {
      const sock = state.getWebSockets(serverTag(srv.system.id))[0]!
      const att = sock.deserializeAttachment() as { lr: number }
      sock.serializeAttachment({ ...att, lr: lastReportMs })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    const downRow = await database(env).agentsFindSystemById(srv.system.id)
    expect(downRow?.status).toBe('down')
    expect(downRow?.down_since).toBeTruthy()
    expect(downRow?.last_seen_at).toBe(lastReportIso)
    expect(downRow?.last_seen_at).not.toBe(downRow?.down_since)

    // When the agent responds to the poll, it recovers to up and clears down_since.
    const poll = decodeCbor(await pollPromise) as Map<unknown, unknown>
    conn.ws.send(buildCombinedDataResponse(poll.get(2) as number, { hostname: 'silent-up-host', includeDetails: false }))

    await waitForStatus(srv.system.id, s => s.reportCount >= 2)
    // Wait briefly for agentsMarkSystemUp RPC to settle.
    let row = await database(env).agentsFindSystemById(srv.system.id)
    for (let i = 0; i < 20 && row?.status !== 'up'; i++) {
      await new Promise(r => setTimeout(r, 25))
      row = await database(env).agentsFindSystemById(srv.system.id)
    }
    expect(row?.status).toBe('up')
    expect(row?.down_since).toBeNull()

    conn.ws.close(1000, 'done')
  })
})

describe('TC-07: 10-minute bucket flush, staging on close/replace, retry on failure, daily purge, and history API', () => {
  it('flushes finished buckets in one call with averages, refreshes last_seen_at, preserves on close/replace, retries on failure, and purges >30d daily', async () => {
    const a = await createTestServer('Hist A', 'tok-hist-a')
    const b = await createTestServer('Hist B', 'tok-hist-b')

    const connA = await connectAndVerifyAgent(a.token, 'fp-ha', { hostname: 'hist-a', cpu: 10, memPct: 20, diskPct: 30, tx: 100, rx: 200, loadAvg: [1, 1, 1] })
    const connB = await connectAndVerifyAgent(b.token, 'fp-hb', { hostname: 'hist-b', cpu: 50, memPct: 60, diskPct: 70, tx: 500, rx: 600, loadAvg: [2, 2, 2] })
    await waitForStatus(a.system.id, s => s.reportCount >= 1 && s.factsSynced)
    await waitForStatus(b.system.id, s => s.reportCount >= 1 && s.factsSynced)

    // Backdate both sockets' running buckets to the PREVIOUS 10-minute bucket, with a newer lr than handshake.
    const prevBucket = bucketStart(Date.now()) - BUCKET_SECONDS
    const prevReportMs = prevBucket * 1000 + 120_000
    const prevReportIso = new Date(prevReportMs).toISOString()

    // Also replace connA's socket mid-bucket to prove staged buckets survive socket replacement!
    await runInDurableObject(mainHub(), async (_, state) => {
      const sockA = state.getWebSockets(serverTag(a.system.id))[0]!
      const attA = sockA.deserializeAttachment() as Record<string, unknown>
      sockA.serializeAttachment({
        ...attA,
        lr: prevReportMs,
        bkt: { b: prevBucket, n: 2, cpu: 30, mem: 50, dsk: 60, tx: 300, rx: 500, ld: 2.5 },
      })
      const sockB = state.getWebSockets(serverTag(b.system.id))[0]!
      const attB = sockB.deserializeAttachment() as Record<string, unknown>
      sockB.serializeAttachment({
        ...attB,
        lr: prevReportMs,
        bkt: { b: prevBucket, n: 1, cpu: 50, mem: 60, dsk: 70, tx: 500, rx: 600, ld: 2 },
      })
    })
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec('UPDATE agents_systems SET last_seen_at = ? WHERE id IN (?, ?)', new Date(prevReportMs - 300_000).toISOString(), a.system.id, b.system.id)
    })

    // Replace A (stages A's old bucket into pendingBuckets).
    const connAClosed = waitForClose(connA.ws)
    const connA2 = await connectAndVerifyAgent(a.token, 'fp-ha', { hostname: 'hist-a', cpu: 20, memPct: 30, diskPct: 40, tx: 200, rx: 300, loadAvg: [1, 1, 1] })
    expect(await connAClosed).toBe(CLOSE.replaced)
    await waitForStatus(a.system.id, s => s.reportCount >= 1)

    // Cleanly close B before the boundary flush (stages B's bucket into pendingBuckets).
    const connBClosed = waitForClose(connB.ws)
    connB.ws.close(1000, 'bye')
    await connBClosed
    await new Promise(r => setTimeout(r, 30))

    // Seed an expired (>30 days old) row to prove the daily purge removes it during the flush.
    const expiredBucket = prevBucket - HISTORY_RETENTION_SECONDS - 600
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(
        `INSERT INTO agents_history (system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples) VALUES (?, ?, 1, 2, 3, 4, 5, 0.1, 1)`,
        a.system.id,
        expiredBucket,
      )
      // First flush attempt fails via trigger: buckets must NOT be dropped silently!
      state.storage.sql.exec(`
        CREATE TRIGGER fail_history_insert BEFORE INSERT ON agents_history
        BEGIN SELECT RAISE(ABORT, 'simulated history flush failure'); END;
      `)
    })

    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())

    // Confirm flush failed and pendingBuckets still holds both servers' finished buckets.
    const pendingAfterFail = await runInDurableObject(mainHub(), (_, state) =>
      state.storage.get<Record<string, { s: number; bkt: { b: number } }>>('pendingBuckets'),
    )
    expect(Object.keys(pendingAfterFail ?? {})).toContain(`${a.system.id}:${prevBucket}`)
    expect(Object.keys(pendingAfterFail ?? {})).toContain(`${b.system.id}:${prevBucket}`)

    // Drop the failure trigger and trigger the next alarm: staged buckets flush cleanly!
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec('DROP TRIGGER fail_history_insert')
    })
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())

    const rows = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ system_id: number; bucket: number; cpu: number; mem: number; dsk: number; tx: number; rx: number; load1: number; samples: number }>(
        'SELECT system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples FROM agents_history ORDER BY system_id, bucket',
      ).toArray(),
    )
    expect(rows).toEqual([
      { system_id: a.system.id, bucket: prevBucket, cpu: 15, mem: 25, dsk: 30, tx: 150, rx: 250, load1: 1.25, samples: 2 },
      { system_id: b.system.id, bucket: prevBucket, cpu: 50, mem: 60, dsk: 70, tx: 500, rx: 600, load1: 2, samples: 1 },
    ])

    // Expired row was purged, and last_seen_at was refreshed from the flushed report timestamps.
    expect((await database(env).agentsFindSystemById(b.system.id))?.last_seen_at).toBe(prevReportIso)
    expect(await runInDurableObject(mainHub(), (_, state) => state.storage.get<number>('lastPurgeAt'))).toBeTruthy()

    // Deleting server A removes its history rows too.
    await database(env).agentsDeleteSystem(a.system.id)
    const afterDeleteCount = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_history WHERE system_id = ?', a.system.id).toArray()[0]!.c,
    )
    expect(afterDeleteCount).toBe(0)

    connA2.ws.close(1000, 'done')
  })

  it('serves 24h, 7d (hourly), and 30d (4-hourly) history ranges while preserving gaps and enforcing admin access', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin()
    const memberCookie = await accountSession(adminCookie, 'viewer', 'member')
    const res = await call('/api/admin/servers', { method: 'POST', cookie: adminCookie, body: { name: 'Chart Node' } })
    const { server } = await res.json<ServerCredentialsResponse>()

    const nowSec = Math.floor(Date.now() / 1000)
    // Align to an exact hour boundary so base and base + 600 always aggregate into the same hour.
    const base = Math.floor(nowSec / 3600) * 3600 - 3600 * 6
    await runInDurableObject(mainDb(), (_, state) => {
      // Two points inside the same hour, then a gap of 2 hours, then one point.
      state.storage.sql.exec(
        `INSERT INTO agents_history (system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples) VALUES
          (?, ?, 10, 20, 30, 100, 200, 0.5, 2),
          (?, ?, 30, 40, 30, 300, 400, 1.5, 2),
          (?, ?, 50, 60, 35, 500, 600, 2.5, 1)`,
        server.id, base,
        server.id, base + 600,
        server.id, base + 3600 * 3,
      )
    })

    expect((await call(`/api/admin/servers/${server.id}`)).status).toBe(401)
    expect((await call(`/api/admin/servers/${server.id}`, { cookie: memberCookie })).status).toBe(403)
    expect((await call('/api/admin/servers/99999', { cookie: adminCookie })).status).toBe(404)

    const r24 = await (await call(`/api/admin/servers/${server.id}?range=24h`, { cookie: adminCookie })).json<ServerDetailResponse>()
    expect(r24.stepSeconds).toBe(600)
    expect(r24.toBucket - r24.fromBucket).toBe(24 * 3600)
    expect(r24.history).toHaveLength(3)

    const r7d = await (await call(`/api/admin/servers/${server.id}?range=7d`, { cookie: adminCookie })).json<ServerDetailResponse>()
    expect(r7d.stepSeconds).toBe(3600)
    expect(r7d.toBucket - r7d.fromBucket).toBe(7 * 86_400)
    // Hourly aggregation merges the first two points, preserves the gap (no synthetic zero point).
    expect(r7d.history).toHaveLength(2)
    expect(r7d.history[0]?.cpu).toBe(20)
    expect(r7d.history[0]?.samples).toBe(4)
    expect(r7d.history[1]?.cpu).toBe(50)

    const r30d = await (await call(`/api/admin/servers/${server.id}?range=30d`, { cookie: adminCookie })).json<ServerDetailResponse>()
    expect(r30d.stepSeconds).toBe(14_400)
    expect(r30d.toBucket - r30d.fromBucket).toBe(30 * 86_400)
    expect(r30d.history.length).toBeGreaterThanOrEqual(1)
  })
})

describe('TC-13: backup includes hub key and servers, excludes agents_history rows', () => {
  it('lists agents_history in rowlessTables and dumps schema only for history while keeping servers and hub key', async () => {
    expect(ROWLESS_TABLES).toContain('agents_history')
    const srv = await createTestServer('Backup Node', 'tok-backup-001')
    const bucket = bucketStart(Date.now()) - BUCKET_SECONDS
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(
        `INSERT INTO agents_history (system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples) VALUES (?, ?, 42.5, 55.5, 60.0, 1234, 5678, 1.2, 5)`,
        srv.system.id,
        bucket,
      )
    })

    const dump = await runInDurableObject(mainDb(), (_, state) =>
      [...dumpChunks(state.storage.sql, { appName: 'Pantaw', username: 'owner', now: new Date() })].join(''),
    )
    expect(dump).toContain('CREATE TABLE agents_history')
    expect(dump).toContain('WITHOUT ROWID')
    expect(dump).not.toContain('INSERT INTO "agents_history"')
    expect(dump).toContain('INSERT INTO "agents_hub_keys"')
    expect(dump).toContain('INSERT INTO "agents_systems"')
    expect(dump).toContain('Backup Node')
  })
})

describe('TC-12: on-demand Docker containers via AgentHub', () => {
  it('returns live containers without storing them, enforces admin access, and returns exact disconnected & timeout messages', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin()
    const memberCookie = await accountSession(adminCookie, 'pegawai2', 'member')
    const res = await call('/api/admin/servers', { method: 'POST', cookie: adminCookie, body: { name: 'Docker Host' } })
    const created = await res.json<ServerCredentialsResponse>()

    // Access control & missing server
    expect((await call(`/api/admin/servers/${created.server.id}/containers`)).status).toBe(401)
    expect((await call(`/api/admin/servers/${created.server.id}/containers`, { cookie: memberCookie })).status).toBe(403)
    expect((await call('/api/admin/servers/99999/containers', { cookie: adminCookie })).status).toBe(404)

    // Disconnected agent answers with exact SPEC message.
    const disc = await call(`/api/admin/servers/${created.server.id}/containers`, { cookie: adminCookie })
    expect(disc.status).toBe(503)
    expect(await disc.json()).toEqual({ error: CONTAINER_ERRORS.disconnected })

    // Connect agent and answer the on-demand container fetch with 2 containers.
    const conn = await connectAndVerifyAgent(created.token, 'fp-docker', { hostname: 'docker-host' })
    await waitForStatus(created.server.id, s => s.reportCount >= 1 && s.factsSynced)

    const reqPromise = nextBinaryMessage(conn.ws)
    const apiPromise = call(`/api/admin/servers/${created.server.id}/containers`, { cookie: adminCookie })
    const req = decodeCbor(await reqPromise) as Map<unknown, unknown>
    expect(req.get(0)).toBe(ACTION.GetData)
    const reqId = req.get(2) as number

    const containersPayload = encodeCbor(new Map<number, unknown>([
      [0, reqId],
      [1, new Map<number, unknown>([
        [0, new Map<number, unknown>([[0, 10], [4, 25], [11, 40], [28, [0.5, 0.4, 0.3]]])],
        [1, new Map<number, unknown>([[5, 999], [6, 10], [7, 25], [8, 40], [10, '0.22.0'], [19, [0.5, 0.4, 0.3]]])],
        [2, [
          new Map<number, unknown>([[0, 'nginx'], [1, 1.25], [2, 64.5], [5, 2], [6, 'Up 3 hours (healthy)'], [7, 'c1'], [8, 'nginx:alpine']]),
          new Map<number, unknown>([[0, 'worker'], [1, 3.5], [2, 256.2], [5, 3], [6, 'Up 10 min (unhealthy)'], [7, 'c2'], [8, 'app:latest']]),
        ]],
      ])],
    ]))
    conn.ws.send(containersPayload)

    const okRes = await apiPromise
    expect(okRes.status).toBe(200)
    const body = await okRes.json<ContainersResponse>()
    expect(body.containers).toEqual([
      { id: 'c1', name: 'nginx', image: 'nginx:alpine', status: 'Up 3 hours (healthy)', health: 2, cpu: 1.25, mem: 64.5 },
      { id: 'c2', name: 'worker', image: 'app:latest', status: 'Up 10 min (unhealthy)', health: 3, cpu: 3.5, mem: 256.2 },
    ])

    // Containers are NOT persisted in Db or socket attachment.
    const dbDump = JSON.stringify(await database(env).agentsFindSystemById(created.server.id))
    expect(dbDump).not.toContain('nginx:alpine')
    const attDump = await runInDurableObject(mainHub(), (_, state) =>
      JSON.stringify(state.getWebSockets(serverTag(created.server.id))[0]!.deserializeAttachment()),
    )
    expect(attDump).not.toContain('nginx:alpine')

    // Silent agent times out with exact SPEC message.
    const silentReqPromise = nextBinaryMessage(conn.ws)
    const timedOut = await mainHub().fetchContainers(created.server.id, 100)
    await silentReqPromise
    expect(timedOut).toEqual({ ok: false, error: 'timeout', message: CONTAINER_ERRORS.timeout })

    // No leaked waiter entries after timeout.
    const remainingWaiters = await runInDurableObject(mainHub(), instance =>
      ((instance as unknown as { containerWaiters: Map<string, unknown> }).containerWaiters).size,
    )
    expect(remainingWaiters).toBe(0)

    conn.ws.close(1000, 'done')
  })
})

async function waitForAlertLog(cookie: string, minCount: number) {
  let overview = await (await call('/api/admin/alerts', { cookie })).json<AlertsOverview>()
  for (let i = 0; i < 60 && overview.log.length < minCount; i++) {
    await new Promise(r => setTimeout(r, 25))
    overview = await (await call('/api/admin/alerts', { cookie })).json<AlertsOverview>()
  }
  return overview
}

describe('TC-09, TC-10, TC-11: Telegram alerts, down/recovery, thresholds, and cleanup', () => {
  it('TC-09: deleting a server removes history and alert state while keeping alerts_log entries; rotating token clears alert state', async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await alertsOn(cookie)
    const created = await (await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Cleanup Host' } })).json<ServerCredentialsResponse>()
    const id = created.server.id

    const conn = await connectAndVerifyAgent(created.token, 'fp-cleanup', { hostname: 'cleanup-host' })
    await waitForStatus(id, s => s.reportCount >= 1 && s.factsSynced)

    // Seed history and trigger a down alert.
    const bucket = bucketStart(Date.now()) - BUCKET_SECONDS
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(
        'INSERT INTO agents_history (system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples) VALUES (?, ?, 50, 50, 50, 100, 100, 1, 1)',
        id,
        bucket,
      )
    })
    const closed = waitForClose(conn.ws)
    conn.ws.close(1000, 'drop')
    await closed
    await new Promise(r => setTimeout(r, 30))

    await runInDurableObject(mainHub(), async (instance, state) => {
      const old = Date.now() - DOWN_AFTER_MS - 1000
      await state.storage.put('pendingDown', { [String(id)]: { ls: old, due: old + DOWN_AFTER_MS } })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })
    await waitForAlertLog(cookie, 1)
    expect(telegram.sent.length).toBeGreaterThanOrEqual(1)

    // Rotating token clears alert state and disconnects old token.
    await call(`/api/admin/servers/${id}/token`, { method: 'POST', cookie })
    const stateAfterRotate = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_alert_state WHERE system_id = ?', id).toArray()[0]!.c,
    )
    expect(stateAfterRotate).toBe(0)

    // Re-seed alert state, then delete the server: history + alert state gone, alerts_log kept!
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec("INSERT INTO agents_alert_state (system_id, kind, active, since) VALUES (?, 'cpu', 1, ?)", id, new Date().toISOString())
    })
    expect((await call(`/api/admin/servers/${id}`, { method: 'DELETE', cookie })).status).toBe(200)

    const counts = await runInDurableObject(mainDb(), (_, state) => ({
      systems: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_systems WHERE id = ?', id).toArray()[0]!.c,
      history: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_history WHERE system_id = ?', id).toArray()[0]!.c,
      alertState: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM agents_alert_state WHERE system_id = ?', id).toArray()[0]!.c,
      logs: state.storage.sql.exec<{ c: number }>('SELECT COUNT(*) AS c FROM alerts_log WHERE server_id = ?', id).toArray()[0]!.c,
    }))
    expect(counts).toEqual({ systems: 0, history: 0, alertState: 0, logs: 1 })
  })

  it('TC-10: announces down/recovery once including orphan socket loss, stays silent on quick deploy reconnect and never-connected servers', async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await alertsOn(cookie)

    const orphan = await (await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Orphan Host' } })).json<ServerCredentialsResponse>()
    const deploy = await (await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Deploy Host' } })).json<ServerCredentialsResponse>()
    const pending = await (await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Pending Host' } })).json<ServerCredentialsResponse>()

    const orphanConn = await connectAndVerifyAgent(orphan.token, 'fp-orphan', { hostname: 'orphan' })
    const deployConn = await connectAndVerifyAgent(deploy.token, 'fp-deploy', { hostname: 'deploy' })
    await waitForStatus(orphan.server.id, s => s.reportCount >= 1 && s.factsSynced)
    await waitForStatus(deploy.server.id, s => s.reportCount >= 1 && s.factsSynced)

    // Both sockets vanish without close/error events (deploy/eviction).
    await runInDurableObject(mainHub(), async (instance, state) => {
      for (const sid of [orphan.server.id, deploy.server.id]) {
        const sock = state.getWebSockets(serverTag(sid))[0]!
        const att = sock.deserializeAttachment() as Record<string, unknown>
        sock.serializeAttachment({ ...att, end: true })
      }
      await state.storage.delete('pendingDown')
      ;(instance as unknown as { reconciled: boolean }).reconciled = false
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    // Deploy host reconnects within seconds: must announce nothing!
    const deployBack = await connectAndVerifyAgent(deploy.token, 'fp-deploy', { hostname: 'deploy' })
    await waitForStatus(deploy.server.id, s => s.reportCount >= 1)
    expect(telegram.sent).toHaveLength(0)

    // Orphan host stays gone past the 3-min grace window: marked down and announced ONCE.
    await runInDurableObject(mainHub(), async (instance, state) => {
      const pd = await state.storage.get<Record<string, { ls: number; due: number }>>('pendingDown')
      pd![String(orphan.server.id)]!.due = Date.now() - 1000
      await state.storage.put('pendingDown', pd)
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
      // Second alarm must NOT announce down again.
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })

    let ov = await waitForAlertLog(cookie, 1)
    expect(ov.log.map(e => [e.kind, e.server_name, e.status])).toEqual([['down', 'Orphan Host', 'sent']])
    expect(telegram.sent).toHaveLength(1)

    // Orphan host reconnects: announces recovery ONCE.
    const orphanBack = await connectAndVerifyAgent(orphan.token, 'fp-orphan', { hostname: 'orphan' })
    await waitForStatus(orphan.server.id, s => s.reportCount >= 1)
    ov = await waitForAlertLog(cookie, 2)
    expect(ov.log.map(e => [e.kind, e.server_name, e.status])).toEqual([
      ['up', 'Orphan Host', 'sent'],
      ['down', 'Orphan Host', 'sent'],
    ])
    // Pending host never triggered any alert.
    expect(ov.log.some(e => e.server_id === pending.server.id)).toBe(false)
    expect(telegram.sent).toHaveLength(2)

    orphanConn.ws.close(1000, 'cleanup')
    deployConn.ws.close(1000, 'cleanup')
    deployBack.ws.close(1000, 'cleanup')
    orphanBack.ws.close(1000, 'cleanup')
  })

  it('TC-11: evaluates 10-minute threshold alerts with 5-point hysteresis, skips 0, avoids double announce on retry, and logs failures without blocking collection', async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await alertsOn(cookie, { 'alerts.cpuThreshold': 80, 'alerts.memThreshold': 0, 'alerts.diskThreshold': 90 })

    const srv = await (await call('/api/admin/servers', { method: 'POST', cookie, body: { name: 'Thresh Host' } })).json<ServerCredentialsResponse>()
    const id = srv.server.id
    const b0 = bucketStart(Date.now()) - BUCKET_SECONDS * 6

    // 1. CPU 80 (>=80) starts cpu_high once; mem 99 with threshold 0 raises nothing; disk 89 (<90) raises nothing.
    const r1 = await database(env).agentsFlushHistory([
      { systemId: id, bucket: b0, cpu: 80, mem: 99, dsk: 89, tx: 10, rx: 20, load1: 2, samples: 10 },
    ], [], null)
    expect(r1.alerts.map(a => a.kind)).toEqual(['cpu_high'])

    // 2. Duplicate/retried flush with CPU 85 stays active and does NOT announce twice.
    const r2 = await database(env).agentsFlushHistory([
      { systemId: id, bucket: b0 + 600, cpu: 85, mem: 99, dsk: 89, tx: 10, rx: 20, load1: 2, samples: 10 },
    ], [], null)
    expect(r2.alerts).toEqual([])

    // 3. Inside 5-point hysteresis band (76 > 75): stays active, emits nothing.
    const r3 = await database(env).agentsFlushHistory([
      { systemId: id, bucket: b0 + 1200, cpu: 76, mem: 99, dsk: 89, tx: 10, rx: 20, load1: 2, samples: 10 },
    ], [], null)
    expect(r3.alerts).toEqual([])

    // 4. Drops to 75 (<= 80 - 5): ends once with cpu_ok.
    const r4 = await database(env).agentsFlushHistory([
      { systemId: id, bucket: b0 + 1800, cpu: 75, mem: 99, dsk: 89, tx: 10, rx: 20, load1: 2, samples: 10 },
    ], [], null)
    expect(r4.alerts.map(a => a.kind)).toEqual(['cpu_ok'])

    // 5. Failed flush rolls back alert_state so retry announces ONCE (not zero, not twice).
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec(`
        CREATE TRIGGER fail_hist_tc11 BEFORE INSERT ON agents_history
        BEGIN SELECT RAISE(ABORT, 'transient failure'); END;
      `)
    })
    await runInDurableObject(mainHub(), instance => (instance as unknown as { flushFinishedBuckets: (now: number) => Promise<void> }).flushFinishedBuckets(Date.now()).catch(() => {}))
    // Use pendingBuckets directly so the real alarm() catches and rolls back cleanly.
    await runInDurableObject(mainHub(), async (instance, state) => {
      await state.storage.put('pendingBuckets', {
        [`${id}:${b0 + 2400}`]: {
          s: id,
          bkt: { b: b0 + 2400, n: 1, cpu: 92, mem: 50, dsk: 50, tx: 10, rx: 20, ld: 3 },
          lr: Date.now() - 60_000,
        },
      })
      await (instance as unknown as { alarm: () => Promise<void> }).alarm()
    })
    const activeAfterRollback = await runInDurableObject(mainDb(), (_, state) =>
      state.storage.sql.exec<{ active: number }>("SELECT active FROM agents_alert_state WHERE system_id = ? AND kind = 'cpu'", id).toArray()[0]?.active ?? 0,
    )
    expect(activeAfterRollback).toBe(0)
    await runInDurableObject(mainDb(), (_, state) => {
      state.storage.sql.exec('DROP TRIGGER fail_hist_tc11')
    })

    // Connect real socket, stage bucket b0 + 2400, fail Telegram send, confirm logged as failed (no token leak) & polling continues!
    telegram.answer = () => Response.json({ ok: false, description: `Bot error ${TOKEN}` }, { status: 500 })
    const conn = await connectAndVerifyAgent(srv.token, 'fp-thresh', { hostname: 'thresh-host' })
    await waitForStatus(id, s => s.reportCount >= 1 && s.factsSynced)

    await runInDurableObject(mainHub(), async (_, state) => {
      await state.storage.put('pendingBuckets', {
        [`${id}:${b0 + 2400}`]: {
          s: id,
          bkt: { b: b0 + 2400, n: 1, cpu: 92, mem: 50, dsk: 50, tx: 10, rx: 20, ld: 3 },
          lr: Date.now() - 60_000,
        },
      })
    })
    const pollPromise = nextBinaryMessage(conn.ws)
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    // Polling still happened immediately despite Telegram failing!
    const pollReq = decodeCbor(await pollPromise) as Map<unknown, unknown>
    expect(pollReq.get(0)).toBe(ACTION.GetData)

    const ov = await waitForAlertLog(cookie, 1)
    expect(ov.log[0]).toMatchObject({ kind: 'cpu_high', server_name: 'Thresh Host', status: 'failed' })
    expect(JSON.stringify(ov)).not.toContain(TOKEN)
    // Failed send is NOT retried: only 1 Telegram call happened.
    expect(telegram.sent).toHaveLength(1)

    // Alerts turned off logs `off`.
    await saveAlerts(cookie, { 'alerts.enabled': false })
    const prevBucket = b0 + 3000
    await runInDurableObject(mainHub(), async (_, state) => {
      await state.storage.put('pendingBuckets', {
        [`${id}:${prevBucket}`]: {
          s: id,
          bkt: { b: prevBucket, n: 1, cpu: 50, mem: 50, dsk: 50, tx: 10, rx: 20, ld: 1 },
          lr: Date.now() - 30_000,
        },
      })
    })
    await runInDurableObject(mainHub(), instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    const ov2 = await waitForAlertLog(cookie, 2)
    expect(ov2.log[0]).toMatchObject({ kind: 'cpu_ok', server_name: 'Thresh Host', status: 'off' })
    expect(telegram.sent).toHaveLength(1)

    conn.ws.close(1000, 'done')
  })
})
