import { describe, expect, it } from 'vitest'
import { SELF, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { database } from '@/server/db'
import { decodeCbor, encodeCbor } from './cbor'
import { generateHubEd25519Keypair, sha256Hex, signEd25519, verifyEd25519 } from './crypto'
import { ACTION, POLL_INTERVAL_MS } from './contract'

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

function buildCombinedDataResponse(requestId: number): Uint8Array {
  const details = new Map<number, unknown>([
    [0, 'test-host'],
    [1, '6.8.0-test'],
    [2, 4],
    [3, 8],
    [4, 'AMD Ryzen Test CPU'],
    [5, 0],
    [6, 'Ubuntu 24.04 LTS'],
    [7, 'amd64'],
    [9, 16_000_000_000],
  ])
  const stats = new Map<number, unknown>([
    [0, 12.5],
    [2, 16.0],
    [3, 4.5],
    [4, 28.12],
    [5, 2.0],
    [9, 100.0],
    [10, 40.0],
    [11, 40.0],
    [26, [1024, 2048]],
    [28, [0.42, 0.35, 0.28]],
    // Uint8Slice encodes as CBOR byte string (major type 2) in Beszel.
    [34, new Uint8Array([10, 15, 8, 20, 5, 12, 18, 12])],
    [41, [16_000_000_000, 4_500_000_000, 2_000_000_000, 0]],
    [43, [12, 3, 25]],
  ])
  const info = new Map<number, unknown>([
    [3, 8],
    [5, 123456],
    [6, 12.5],
    [7, 28.12],
    [8, 40.0],
    [10, '0.22.0'],
    [18, 3072],
    [19, [0.42, 0.35, 0.28]],
    [20, 2],
  ])
  const container = new Map<number, unknown>([
    [0, 'web-app'],
    [1, 1.2],
    [2, 128.5],
    [5, 2],
    [6, 'Up 2 hours (healthy)'],
    [7, 'abc123def456'],
    [8, 'nginx:alpine'],
  ])
  const combined = new Map<number, unknown>([
    [0, stats],
    [1, info],
    [2, [container]],
    [4, details],
    [5, false],
    [6, new Map()],
  ])
  return encodeCbor(new Map<number, unknown>([
    [0, requestId],
    [1, combined],
  ]))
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
    // CBOR float16 for 1.5 is 0xf9 0x3e 0x00, for 0.0 is 0xf9 0x00 0x00
    expect(decodeCbor(new Uint8Array([0xf9, 0x3e, 0x00]))).toBe(1.5)
    expect(decodeCbor(new Uint8Array([0xf9, 0x00, 0x00]))).toBe(0)
  })
})

describe('agents Ed25519 crypto', () => {
  it('generates an OpenSSH ssh-ed25519 keypair and signs/verifies raw 64-byte signatures', async () => {
    const pair = await generateHubEd25519Keypair()
    expect(pair.publicKeySsh.startsWith('ssh-ed25519 ')).toBe(true)
    const token = 'spike-token-123456'
    const sig = await signEd25519(pair.privateKeyPkcs8, token)
    expect(sig.byteLength).toBe(64)
    expect(await verifyEd25519(pair.publicKeySsh, token, sig)).toBe(true)
    expect(await verifyEd25519(pair.publicKeySsh, 'wrong-token', sig)).toBe(false)
  })
})

describe('agents /api/beszel/agent-connect', () => {
  it('rejects missing headers, wrong token, and invalid semver', async () => {
    const missing = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect')
    expect(missing.status).toBe(400)

    const wrongToken = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': 'nope', 'X-Beszel': '0.22.0' },
    })
    expect(wrongToken.status).toBe(401)
    expect(await wrongToken.text()).toBe('Invalid token')

    const token = 'valid-semver-check-token'
    await database(env).agentsRegisterToken(await sha256Hex(token), 'Test Server')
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

  it('completes CheckFingerprint handshake, verifies Ed25519 signature, decodes GetData, and polls on alarm', async () => {
    const token = 'spike-handshake-token-001'
    const tokenHash = await sha256Hex(token)
    await database(env).agentsRegisterToken(tokenHash, 'Spike Host')

    const res = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: {
        Upgrade: 'websocket',
        'X-Token': token,
        'X-Beszel': '0.22.0',
      },
    })
    expect(res.status).toBe(101)
    const ws = res.webSocket
    expect(ws).toBeTruthy()
    ws!.accept()

    // 1. Wait for CheckFingerprint request from hub
    const challengeRaw = await nextBinaryMessage(ws!)
    const challenge = decodeCbor(challengeRaw) as Map<unknown, unknown>
    expect(challenge.get(0)).toBe(ACTION.CheckFingerprint)
    const challengeData = challenge.get(1) as Map<unknown, unknown>
    const challengeId = challenge.get(2) as number
    const signature = challengeData.get(0) as Uint8Array
    expect(signature).toBeInstanceOf(Uint8Array)
    expect(signature.byteLength).toBe(64)
    expect(challengeData.get(1)).toBe(true)

    // 2. Verify Ed25519 signature using the hub's OpenSSH public key
    const hubKey = await database(env).agentsGetHubKey()
    expect(hubKey).toBeTruthy()
    expect(await verifyEd25519(hubKey!.publicKeySsh, token, signature)).toBe(true)
    expect(await verifyEd25519(hubKey!.publicKeySsh, 'other-token', signature)).toBe(false)

    // 3. Respond with FingerprintResponse
    const fpResp = encodeCbor(new Map<number, unknown>([
      [0, challengeId],
      [2, new Map<number, unknown>([
        [0, 'fp-test-abc123'],
        [1, 'test-host'],
        [2, '45876'],
        [3, 'Spike Host'],
      ])],
    ]))
    const nextDataPromise = nextBinaryMessage(ws!)
    ws!.send(fpResp)

    // 4. Hub sends initial GetData request right after verifying fingerprint
    const dataReqRaw = await nextDataPromise
    const dataReq = decodeCbor(dataReqRaw) as Map<unknown, unknown>
    expect(dataReq.get(0)).toBe(ACTION.GetData)
    const dataReqOptions = dataReq.get(1) as Map<unknown, unknown>
    expect(dataReqOptions.get(0)).toBe(60_000)
    expect(dataReqOptions.get(1)).toBe(true)
    const dataReqId = dataReq.get(2) as number

    // 5. Respond with CombinedData
    const reportBytes = buildCombinedDataResponse(dataReqId)
    ws!.send(reportBytes)

    // Wait briefly for DO webSocketMessage to finish processing
    const relay = env.AGENT_RELAY.getByName(tokenHash)
    let status = await relay.status()
    for (let i = 0; i < 20 && status.reportCount < 1; i++) {
      await new Promise(r => setTimeout(r, 25))
      status = await relay.status()
    }

    expect(status.connected).toBe(true)
    expect(status.verified).toBe(true)
    expect(status.fingerprint).toBe('fp-test-abc123')
    expect(status.reportCount).toBe(1)
    expect(status.lastPayloadBytes).toBe(reportBytes.byteLength)
    expect(status.attachmentBytes).toBeLessThan(1800)
    expect(status.summary?.hostname).toBe('test-host')
    expect(status.summary?.osName).toBe('Ubuntu 24.04 LTS')
    expect(status.summary?.cores).toBe(4)
    expect(status.summary?.threads).toBe(8)
    expect(status.latestReport?.stats.cpuCoresUsage).toEqual([10, 15, 8, 20, 5, 12, 18, 12])
    expect(status.latestReport?.containers).toHaveLength(1)
    expect(status.latestReport?.containers[0]?.name).toBe('web-app')
    expect(status.nextAlarmAt).toBeTruthy()
    const alarmDelta = new Date(status.nextAlarmAt!).getTime() - Date.now()
    expect(alarmDelta).toBeGreaterThan(POLL_INTERVAL_MS - 10_000)

    // 6. Trigger DO alarm and verify it sends another GetData
    const alarmPollPromise = nextBinaryMessage(ws!)
    await runInDurableObject(relay, instance => (instance as unknown as { alarm: () => Promise<void> }).alarm())
    const alarmPoll = decodeCbor(await alarmPollPromise) as Map<unknown, unknown>
    expect(alarmPoll.get(0)).toBe(ACTION.GetData)
    expect((await relay.status()).alarmCount).toBe(1)

    ws!.close(1000, 'done')
  })

  it('rejects a second agent connecting with the same token but a different fingerprint', async () => {
    const token = 'spike-fp-mismatch-token'
    const tokenHash = await sha256Hex(token)
    await database(env).agentsRegisterToken(tokenHash, 'Pinned Host')
    await database(env).agentsRecordFingerprint(tokenHash, { fingerprint: 'original-fp', agentVersion: '0.22.0' })

    const res = await SELF.fetch('https://pantaw.local/api/beszel/agent-connect', {
      headers: { Upgrade: 'websocket', 'X-Token': token, 'X-Beszel': '0.22.0' },
    })
    expect(res.status).toBe(101)
    const ws = res.webSocket!
    ws.accept()

    const closed = new Promise<number>(resolve => {
      ws.addEventListener('close', event => resolve(event.code))
    })

    const challenge = decodeCbor(await nextBinaryMessage(ws)) as Map<unknown, unknown>
    const challengeId = challenge.get(2) as number
    ws.send(encodeCbor(new Map<number, unknown>([
      [0, challengeId],
      [2, new Map<number, unknown>([[0, 'impostor-fp']])],
    ])))

    const code = await closed
    expect(code).toBe(4003)
  })
})
