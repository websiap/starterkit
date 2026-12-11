import { describe, expect, it } from 'vitest'
import { dotStuff, openSmtp, SmtpError, type Connect, type SmtpConfig, type SmtpSocket } from './smtp'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

type Handler = (command: string) => string | null

/**
 * Plays an SMTP server: each command line (and each DATA body, as `<data>` + body) goes to `handler`, whose answer
 * (lines joined by \n, or null for silence) is sent back. `log` keeps what the client sent and did.
 */
function server(handler: Handler, greeting: string | null = '220 mail.test ready') {
  const log: string[] = []
  const options: unknown[] = []
  function socket(): SmtpSocket {
    let push!: (text: string) => void
    const readable = new ReadableStream<Uint8Array>({ start(controller) { push = text => controller.enqueue(encoder.encode(text)) } })
    const answer = (reply: string | null) => { if (reply !== null) push(reply.split('\n').map(line => `${line}\r\n`).join('')) }
    let buffer = ''
    let data: string[] | null = null
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        buffer += decoder.decode(chunk)
        let end: number
        while ((end = buffer.indexOf('\r\n')) >= 0) {
          const line = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          if (data) {
            if (line === '.') { log.push(`<data>${data.join('\n')}`); answer(handler(`<data>${data.join('\n')}`)); data = null } else data.push(line)
            continue
          }
          log.push(line)
          const reply = handler(line)
          if (line === 'DATA' && reply?.startsWith('354')) data = []
          answer(reply)
        }
      },
    })
    return { readable, writable, startTls: () => { log.push('<tls>'); return socket() }, close: async () => { log.push('<close>') } }
  }
  const connect: Connect = (address, option) => {
    options.push({ ...address, ...option })
    return socket()
  }
  return { log, options, connect: wrapGreeting(connect, greeting) }
}

/** Sends the greeting as the first bytes of the socket's readable side. */
function wrapGreeting(connect: Connect, greeting: string | null): Connect {
  return (address, options) => {
    const inner = connect(address, options)
    if (!greeting) return inner
    const readable = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(`${greeting}\r\n`))
        const reader = inner.readable.getReader()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) { controller.close(); return }
          controller.enqueue(value)
        }
      },
    })
    return { ...inner, readable, startTls: inner.startTls, close: inner.close }
  }
}

const config: SmtpConfig = { host: 'mail.test', port: 465, security: 'tls', username: 'me@test.id', password: 'pw', clientName: 'test.id' }

/** A well-behaved server; `overrides` change the reply to a command starting with a key. */
const standard = (ehlo: string[], overrides: Record<string, string> = {}): Handler => command => {
  for (const [prefix, reply] of Object.entries(overrides)) if (command.startsWith(prefix)) return reply
  if (command.startsWith('EHLO')) return ['250-mail.test', ...ehlo.slice(0, -1).map(cap => `250-${cap}`), `250 ${ehlo.at(-1)}`].join('\n')
  if (command.startsWith('AUTH PLAIN')) return '235 ok'
  if (command === 'AUTH LOGIN') return '334 VXNlcm5hbWU6'
  if (command === btoa('pw')) return '235 ok'
  if (command === 'STARTTLS') return '220 go ahead'
  if (command.startsWith('MAIL FROM') || command.startsWith('RCPT TO') || command === 'RSET') return '250 ok'
  if (command === 'DATA') return '354 end with .'
  if (command.startsWith('<data>')) return '250 queued'
  if (command === 'QUIT') return '221 bye'
  return '334 next'
}

describe('openSmtp', () => {
  it('sends over implicit TLS with AUTH PLAIN and dot-stuffs the data', async () => {
    const fake = server(standard(['AUTH LOGIN PLAIN', '8BITMIME']))
    const session = await openSmtp(config, fake.connect)
    await session.send({ from: 'me@test.id', to: 'you@test.id', data: 'Subject: hi\r\n\r\n.hidden line\r\nend' })
    await session.close()
    expect(fake.options).toEqual([{ hostname: 'mail.test', port: 465, secureTransport: 'on', allowHalfOpen: false }])
    expect(fake.log).toEqual([
      'EHLO test.id', `AUTH PLAIN ${btoa('\0me@test.id\0pw')}`, 'MAIL FROM:<me@test.id>', 'RCPT TO:<you@test.id>', 'DATA',
      '<data>Subject: hi\n\n..hidden line\nend', 'QUIT', '<close>',
    ])
  })

  it('returns the final reply and logs the conversation without credentials', async () => {
    const fake = server(standard(['STARTTLS', 'AUTH LOGIN'], { '<data>': '250 2.0.0 Ok: queued as ABC123' }))
    const log: string[] = []
    const session = await openSmtp({ ...config, port: 587, security: 'starttls' }, fake.connect, 1000, log)
    expect(await session.send({ from: 'me@test.id', to: 'you@test.id', data: 'hello' })).toBe('250 2.0.0 Ok: queued as ABC123')
    expect(log[0]).toBe('Menghubungi mail.test:587 (STARTTLS)')
    expect(log).toContain('S: 220 mail.test ready')
    expect(log).toContain('TLS aktif')
    expect(log).toContain('C: AUTH LOGIN (kata sandi)')
    expect(log).toContain('C: <isi email, 5 karakter>')
    expect(log.at(-1)).toBe('S: 250 2.0.0 Ok: queued as ABC123')
    expect(log.join('\n')).not.toContain(btoa('pw'))
  })

  it('upgrades with STARTTLS, greets again, and falls back to AUTH LOGIN', async () => {
    const fake = server(standard(['STARTTLS', 'AUTH LOGIN']))
    const session = await openSmtp({ ...config, port: 587, security: 'starttls' }, fake.connect)
    await session.close()
    expect(fake.options[0]).toMatchObject({ port: 587, secureTransport: 'starttls' })
    expect(fake.log.slice(0, 7)).toEqual(['EHLO test.id', 'STARTTLS', '<tls>', 'EHLO test.id', 'AUTH LOGIN', btoa('me@test.id'), btoa('pw')])
  })

  it('refuses STARTTLS mode when the server does not offer it', async () => {
    const fake = server(standard(['AUTH PLAIN']))
    await expect(openSmtp({ ...config, security: 'starttls' }, fake.connect)).rejects.toThrow(/tidak mendukung STARTTLS/)
    expect(fake.log.at(-1)).toBe('<close>')
  })

  it('reports a refused sign-in with the server code, without the credentials', async () => {
    const fake = server(standard(['AUTH PLAIN'], { 'AUTH PLAIN': '535 5.7.8 bad credentials' }))
    const error = await openSmtp(config, fake.connect).catch(error => error as SmtpError)
    expect(error).toBeInstanceOf(SmtpError)
    expect(error).toMatchObject({ code: 535, permanent: true })
    expect(String((error as Error).message)).toContain('535 5.7.8 bad credentials')
    expect(String((error as Error).message)).not.toContain(btoa('\0me@test.id\0pw'))
    expect(fake.log.at(-1)).toBe('<close>')
  })

  it('marks 5xx on a recipient permanent, 4xx temporary, and keeps the session usable', async () => {
    let rcpt = 0
    const fake = server(command => command.startsWith('RCPT') ? ['550 no such user', '451 try later', '250 ok'][rcpt++]! : standard(['AUTH PLAIN'])(command))
    const session = await openSmtp(config, fake.connect)
    const first = await session.send({ from: 'me@test.id', to: 'a@test.id', data: 'x' }).catch(error => error as SmtpError)
    const second = await session.send({ from: 'me@test.id', to: 'b@test.id', data: 'x' }).catch(error => error as SmtpError)
    await session.send({ from: 'me@test.id', to: 'c@test.id', data: 'x' })
    expect(first).toMatchObject({ code: 550, permanent: true })
    expect(second).toMatchObject({ code: 451, permanent: false })
    expect(fake.log.filter(line => line === 'RSET')).toHaveLength(2)
    expect(fake.log).toContain('<data>x')
  })

  it('reads multi-line replies and fails on a silent server', async () => {
    const fake = server(command => command.startsWith('EHLO') ? null : '250 ok')
    await expect(openSmtp(config, fake.connect, 50)).rejects.toThrow(/batas waktu/)
  })

  it('wraps a connection error', async () => {
    const connect: Connect = () => { throw new Error('connection refused') }
    await expect(openSmtp(config, connect)).rejects.toThrow(/Tidak bisa terhubung ke mail.test:465: connection refused/)
  })
})

describe('dotStuff', () => {
  it('doubles leading dots, normalises line ends, and ends with CRLF.CRLF', () => {
    expect(dotStuff('.a\n..b\r\nc')).toBe('..a\r\n...b\r\nc\r\n.\r\n')
    expect(dotStuff('a\r\n')).toBe('a\r\n.\r\n')
  })
})
