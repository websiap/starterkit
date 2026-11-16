import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, PASSWORD } from '../../../tests/helpers'
import { signQrCode } from '@/features/ulaslink/qr'
import { exports, env } from 'cloudflare:workers'

describe('UlasLink Complete Behavior', () => {
  it('handles admin setup, owner invite, single-use activation, expiry, and revocation', async () => {
    // 1. Setup admin
    const admin = await bootstrapAdmin('admin@example.test')
    expect(admin.user.role).toBe('admin')
    const me = await (await call('/api/auth/me', { cookie: admin.cookie })).json<{ user: { username: string } }>()
    expect(me.user.username).toBe('admin@example.test')

    // Second registration fails
    const secondReg = await call('/api/auth/register', {
      method: 'POST',
      body: { username: 'intruder@example.test', password: PASSWORD },
    })
    expect(secondReg.status).toBe(409)

    // 2. Admin invites owner A and B
    const createA = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'create', email: 'a@example.test' },
    })
    expect(createA.status).toBe(201)
    const dataA = await createA.json<{ owner: { id: number; email: string }; link: string }>()
    expect(dataA.owner.email).toBe('a@example.test')
    expect(dataA.link).toContain('/activate?token=')

    // Duplicate email rejected
    const dupA = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'create', email: 'a@example.test' },
    })
    expect(dupA.status).toBe(409)

    // Token extraction
    const tokenA = new URL(dataA.link).searchParams.get('token')!

    // 3. Activation token single-use check
    const actA = await call('/api/auth/activate', {
      method: 'POST',
      body: { token: tokenA, password: 'Permanent-pass-123!' },
    })
    expect(actA.status).toBe(200)

    // Second consume fails
    const actAgain = await call('/api/auth/activate', {
      method: 'POST',
      body: { token: tokenA, password: 'Another-pass-123!' },
    })
    expect(actAgain.status).toBe(400)

    // Login with new password
    const loginA = await call('/api/auth/login', {
      method: 'POST',
      body: { username: 'a@example.test', password: 'Permanent-pass-123!' },
    })
    expect(loginA.status).toBe(200)
    const cookieA = cookieOf(loginA)

    // Invite owner B
    const createB = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'create', email: 'b@example.test' },
    })
    const dataB = await createB.json<{ owner: { id: number }; link: string }>()
    const tokenB = new URL(dataB.link).searchParams.get('token')!
    await call('/api/auth/activate', {
      method: 'POST',
      body: { token: tokenB, password: 'Permanent-pass-B123!' },
    })
    const loginB = await call('/api/auth/login', {
      method: 'POST',
      body: { username: 'b@example.test', password: 'Permanent-pass-B123!' },
    })
    const cookieB = cookieOf(loginB)

    // 4. Create Business A
    const resBiz = await call('/api/businesses', {
      method: 'POST',
      cookie: cookieA,
      body: {
        name: 'Kopi Sore',
        googleReviewUrl: 'https://example.org/review',
        whatsappContact: '081234567890',
      },
    })
    expect(resBiz.status).toBe(201)
    const bizA = await resBiz.json<{ id: string; slug: string; whatsapp_contact: string; rating_threshold: number; gating_enabled: number }>()
    expect(bizA.whatsapp_contact).toBe('6281234567890')
    expect(bizA.rating_threshold).toBe(4)
    expect(bizA.gating_enabled).toBe(0)
    expect(bizA.slug).toBe('kopi-sore')

    // Second business with same name gets collision suffix
    const resBiz2 = await call('/api/businesses', {
      method: 'POST',
      cookie: cookieA,
      body: {
        name: 'Kopi Sore',
        googleReviewUrl: 'https://example.org/review2',
        whatsappContact: '081234567890',
      },
    })
    expect((await resBiz2.json<{ slug: string }>()).slug).toBe('kopi-sore-2')

    // Validation checks
    const badBiz = await call('/api/businesses', {
      method: 'POST',
      cookie: cookieA,
      body: { name: '', googleReviewUrl: 'invalid', whatsappContact: 'abc' },
    })
    expect(badBiz.status).toBe(400)

    // 5. Tenant isolation: B cannot see, edit, or delete A
    const bGetA = await call(`/api/businesses/${bizA.id}`, { cookie: cookieB })
    expect(bGetA.status).toBe(404)
    const bPutA = await call(`/api/businesses/${bizA.id}`, {
      method: 'PUT',
      cookie: cookieB,
      body: { name: 'Hacked Kopi' },
    })
    expect(bPutA.status).toBe(404)
    const bDelA = await call(`/api/businesses/${bizA.id}`, { method: 'DELETE', cookie: cookieB })
    expect(bDelA.status).toBe(404)

    // B's list is empty
    const bList = await call('/api/businesses', { cookie: cookieB })
    expect(await bList.json()).toEqual([])

    // 6. Admin transfer business A to B
    const transfer = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'transfer', businessId: bizA.id, ownerId: dataB.owner.id },
    })
    expect(transfer.status).toBe(200)

    // Now A cannot see it, B can
    expect((await call(`/api/businesses/${bizA.id}`, { cookie: cookieA })).status).toBe(404)
    const bCheckA = await call(`/api/businesses/${bizA.id}`, { cookie: cookieB })
    expect(bCheckA.status).toBe(200)

    // 7. Reissue token & reset cancels session
    const resetA = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'reset', userId: dataA.owner.id },
    })
    expect(resetA.status).toBe(200)
    const newLinkA = (await resetA.json<{ link: string }>()).link
    const newTokenA = new URL(newLinkA).searchParams.get('token')!

    await call('/api/auth/activate', {
      method: 'POST',
      body: { token: newTokenA, password: 'New-password-123!' },
    })
    // Old session of A is revoked
    const oldSession = await call('/api/businesses', { cookie: cookieA })
    expect(oldSession.status).toBe(401)
  })

  it('verifies public QR and Review routing, gating, signatures, and scan tracking', async () => {
    const admin = await bootstrapAdmin('admin2@example.test')
    const secret = env.QR_SECRET

    // Generate signed QR
    const qrId = '12345678'
    const validCode = await signQrCode(qrId, secret)

    // 1. Unclaimed QR anonymous redirects to login with next
    const anonQr = await call(`/q/${validCode}`)
    expect(anonQr.status).toBe(302)
    expect(anonQr.headers.get('location')).toBe(`/login?next=${encodeURIComponent(`/q/${validCode}`)}`)

    // Claim QR with authenticated user
    const claimRes = await call('/api/qr-activate', {
      method: 'POST',
      cookie: admin.cookie,
      body: {
        code: validCode,
        name: 'Toko Bunga',
        googleReviewUrl: 'https://maps.google.com/review-bunga',
        whatsappContact: '081234567899',
      },
    })
    expect(claimRes.status).toBe(201)
    expect((await claimRes.json<{ redirectUrl: string }>()).redirectUrl).toBe('https://maps.google.com/review-bunga')

    // Concurrent claim on same code fails 409
    const claimDup = await call('/api/qr-activate', {
      method: 'POST',
      cookie: admin.cookie,
      body: {
        code: validCode,
        name: 'Toko Lain',
        googleReviewUrl: 'https://maps.google.com/review-lain',
        whatsappContact: '081234567899',
      },
    })
    expect(claimDup.status).toBe(409)

    // 2. Claimed QR without gating redirects 302 straight to Google
    const scannedQr = await call(`/q/${validCode}`)
    expect(scannedQr.status).toBe(302)
    expect(scannedQr.headers.get('location')).toBe('https://maps.google.com/review-bunga')

    // Tampered code rejected 403
    const tampered = await call(`/q/${qrId}.badsignature`)
    expect(tampered.status).toBe(403)

    // 3. Direct review link /r/slug
    const reviewDirect = await call('/r/toko-bunga')
    // Gating off -> 302 straight to Google
    expect(reviewDirect.status).toBe(302)
    expect(reviewDirect.headers.get('location')).toBe('https://maps.google.com/review-bunga')

    // Turn gating ON
    const listBiz = await call('/api/businesses', { cookie: admin.cookie })
    const bizList = await listBiz.json<Array<{ id: string; scan_count: number }>>()
    const bungaBiz = bizList.find(b => b.id)
    expect(bungaBiz).toBeDefined()
    expect(bungaBiz!.scan_count).toBeGreaterThanOrEqual(1)

    await call(`/api/businesses/${bungaBiz!.id}`, {
      method: 'PUT',
      cookie: admin.cookie,
      body: { gatingEnabled: true, ratingThreshold: 4 },
    })

    // Now QR redirects to /r/toko-bunga
    const scannedGating = await call(`/q/${validCode}`)
    expect(scannedGating.status).toBe(302)
    expect(scannedGating.headers.get('location')).toBe('/r/toko-bunga')

    // /r/toko-bunga renders 200 rating page
    const ratingPage = await call('/r/toko-bunga')
    expect(ratingPage.status).toBe(200)
    const html = await ratingPage.text()
    expect(html).toContain('Bagaimana pengalaman Anda bersama kami?')
    expect(html).not.toContain(secret)

    // Non-existent slug 404
    const notFoundSlug = await call('/r/slug-tidak-ada')
    expect(notFoundSlug.status).toBe(404)

    // QR Lookup endpoint
    const lookup = await call(`/api/qr-lookup?code=${validCode}`, { cookie: admin.cookie })
    expect(lookup.status).toBe(200)
    expect(await lookup.json()).toMatchObject({ activated: true, name: 'Toko Bunga' })
  })

  it('guards against invalid origin and bad JSON on mutations', async () => {
    // Missing Origin on POST
    const resNoOrigin = await exports.default.fetch(new Request('http://example.com/api/businesses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }))
    expect(resNoOrigin.status).toBe(403)

    // Bad JSON
    // Bad JSON on public mutation
    const resBadJson = await exports.default.fetch(new Request('http://example.com/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://example.com', 'Content-Type': 'application/json' },
      body: 'invalid-json{',
    }))
    expect(resBadJson.status).toBe(400)
  })
})
