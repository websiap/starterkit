import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import superjson from 'superjson'
import { BUSY_MESSAGE } from '@/server/lock'
import { ORIGIN, bootstrapAdmin, call, loginName } from '../../../tests/helpers'
import { appClient, failure, keyOf } from './testing'
import { publicProcedure, router, serve, type Context } from './trpc'

afterEach(() => { vi.restoreAllMocks() })

describe('/api/trpc', () => {
  it('answers a batch of a public procedure and one that needs a key in one request', async () => {
    const { user } = await bootstrapAdmin()
    const requests: Request[] = []
    const app = appClient(await keyOf(user.id), requests)
    const [config, me] = await Promise.all([app.config.clientConfig.query(), app.users.whoami.query()])
    expect(requests.map(request => new URL(request.url).pathname)).toEqual(['/api/trpc/config.clientConfig,users.whoami'])
    expect(requests[0]!.headers.get('Origin')).toBeNull()
    expect(config).toMatchObject({ publicUrl: ORIGIN, publicApiUrl: `${ORIGIN}/api`, auth: { disableSignups: true }, inference: { isConfigured: false } })
    expect(config).not.toHaveProperty('demoMode')
    expect(me).toEqual({ id: String(user.id), name: null, email: loginName('owner'), image: null, localUser: true })
  })

  it('follows the public signup setting', async () => {
    const { cookie } = await bootstrapAdmin()
    const saved = await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })
    expect(saved.status).toBe(200)
    expect((await appClient().config.clientConfig.query()).auth.disableSignups).toBe(false)
  })

  it('answers the public part of a batch without a key, and UNAUTHORIZED for the rest', async () => {
    const app = appClient()
    const [config, me] = await Promise.all([app.config.clientConfig.query(), failure(app.users.whoami.query())])
    expect(config.publicUrl).toBe(ORIGIN)
    // The app compares the message, not only the code.
    expect(me).toEqual({ code: 'UNAUTHORIZED', message: 'UNAUTHORIZED' })
  })

  it('answers NOT_FOUND for an unknown procedure, also to a POST without Origin', async () => {
    const app = appClient() as unknown as { nothing: { here: { query: () => Promise<unknown>; mutate: () => Promise<unknown> } } }
    expect(await failure(app.nothing.here.query())).toMatchObject({ code: 'NOT_FOUND' })
    expect(await failure(app.nothing.here.mutate())).toMatchObject({ code: 'NOT_FOUND' })
  })

  const answer = async (thrown: Error) => {
    const broken = router({ broken: publicProcedure.query(() => { throw thrown }) })
    const context: Context = { env, origin: ORIGIN, clientKey: 'test', user: null, apiKeyId: null }
    const response = await serve(broken, new Request(`${ORIGIN}/api/keepit-app/api/trpc/broken`), async () => context)
    return { status: response.status, text: await response.text() }
  }

  it('hides the details of an unexpected error and logs them', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { status, text } = await answer(new Error('no such table: kp_secret'))
    expect(status).toBe(500)
    expect(text).toContain('Internal server error')
    expect(text).not.toMatch(/kp_secret|stack/)
    expect(log).toHaveBeenCalledOnce()
  })

  it('asks to try again while a backup holds the database', async () => {
    const { status, text } = await answer(new Error(BUSY_MESSAGE))
    expect(status).toBe(503)
    const { error } = JSON.parse(text) as { error: Parameters<typeof superjson.deserialize>[0] }
    expect(superjson.deserialize(error)).toMatchObject({ message: expect.stringContaining('Try again'), data: { code: 'SERVICE_UNAVAILABLE' } })
  })
})

describe('/api/health', () => {
  it('answers without a session', async () => {
    const response = await exports.default.fetch(new Request(`${ORIGIN}/api/health`))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'ok' })
  })
})
