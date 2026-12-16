// A small SMTP client (RFC 5321) over Cloudflare's TCP sockets: implicit TLS or STARTTLS, AUTH PLAIN or LOGIN, one
// session for several messages. Cloudflare blocks port 25, so a server is reached on 465 or 587. The socket factory
// is a parameter so tests can play a server's side.
import { base64 } from './mime'
import { t } from '@/locale'

export type SmtpConfig = {
  host: string
  port: number
  security: 'tls' | 'starttls'
  username: string
  password: string
  /** The name given in EHLO: the sender's domain. */
  clientName: string
}

export type Envelope = { from: string; to: string; data: string }

/** What a server refused, or a connection that failed. `permanent` is a 5xx reply: trying again will not help. */
export class SmtpError extends Error {
  constructor(message: string, readonly code: number | null = null) {
    super(message)
    this.name = 'SmtpError'
  }
  get permanent() { return this.code !== null && this.code >= 500 && this.code < 600 }
}

/** The subset of `cloudflare:sockets`' `Socket` the client uses. */
export type SmtpSocket = {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  startTls(): SmtpSocket
  close(): Promise<void>
}

export type Connect = (address: { hostname: string; port: number }, options: { secureTransport: 'on' | 'starttls'; allowHalfOpen: boolean }) => SmtpSocket

export type SmtpSession = {
  /** Answers the server's final reply (`250 2.0.0 Ok: queued as …`). */
  send(envelope: Envelope): Promise<string>
  close(): Promise<void>
}

const TIMEOUT = 20_000
const encoder = new TextEncoder()

type Reply = { code: number; lines: string[] }

/** Lines starting with a dot get another one, and the data ends with `CRLF.CRLF` (RFC 5321 4.5.2). */
export const dotStuff = (data: string) => `${data.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..').replace(/(\r\n)?$/, '\r\n')}.\r\n`

class Connection {
  #reader: ReadableStreamDefaultReader<Uint8Array>
  #writer: WritableStreamDefaultWriter<Uint8Array>
  #decoder = new TextDecoder()
  #buffer = ''

  constructor(public socket: SmtpSocket, private timeout: number, private log?: string[]) {
    this.#reader = socket.readable.getReader()
    this.#writer = socket.writable.getWriter()
  }

  /** Swaps the plain socket for the TLS one after the server accepted STARTTLS. */
  upgrade() {
    this.#reader.releaseLock()
    this.#writer.releaseLock()
    this.socket = this.socket.startTls()
    this.#reader = this.socket.readable.getReader()
    this.#writer = this.socket.writable.getWriter()
    this.#buffer = ''
  }

  async #line(): Promise<string> {
    for (;;) {
      const end = this.#buffer.indexOf('\r\n')
      if (end >= 0) {
        const line = this.#buffer.slice(0, end)
        this.#buffer = this.#buffer.slice(end + 2)
        return line
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      const timedOut = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SmtpError(t('Server SMTP tidak menjawab (batas waktu habis).'))), this.timeout) })
      const { value, done } = await Promise.race([this.#reader.read(), timedOut]).finally(() => clearTimeout(timer))
      if (done) throw new SmtpError(t('Server SMTP menutup koneksi.'))
      this.#buffer += this.#decoder.decode(value, { stream: true })
    }
  }

  /** One reply, all its lines (`250-...` continues, `250 ...` ends). */
  async reply(): Promise<Reply> {
    const lines: string[] = []
    for (;;) {
      const line = await this.#line()
      const match = /^(\d{3})([ -])(.*)$/.exec(line) ?? /^(\d{3})()$/.exec(line)
      if (!match) throw new SmtpError(t('Jawaban server SMTP tidak dikenali: {line}', { line: line.slice(0, 100) }))
      lines.push(match[3] ?? '')
      if (match[2] !== '-') return { code: Number(match[1]), lines }
    }
  }

  async write(text: string, shown?: string) {
    if (shown !== undefined) this.log?.push(`C: ${shown}`)
    await this.#writer.write(encoder.encode(text))
  }

  /** Sends a command and checks its reply code. `shown` replaces the command in error messages (credentials). */
  async command(text: string, expected: number[], shown = text): Promise<Reply> {
    await this.write(`${text}\r\n`, shown)
    return this.expect(expected, shown)
  }

  async expect(expected: number[], step: string): Promise<Reply> {
    const reply = await this.reply()
    for (const line of reply.lines) this.log?.push(`S: ${reply.code} ${line}`.trimEnd())
    if (!expected.includes(reply.code)) throw new SmtpError(`${step}: ${reply.code} ${reply.lines.join(' ').slice(0, 300)}`, reply.code)
    return reply
  }
}

const capabilities = (reply: Reply) => reply.lines.slice(1).map(line => line.toUpperCase())

async function authenticate(connection: Connection, caps: string[], username: string, password: string) {
  const methods = caps.find(cap => cap.startsWith('AUTH ') || cap.startsWith('AUTH='))?.slice(5).split(/\s+/) ?? []
  if (methods.includes('PLAIN')) {
    await connection.command(`AUTH PLAIN ${base64(`\0${username}\0${password}`)}`, [235], 'AUTH PLAIN')
  } else if (methods.includes('LOGIN')) {
    await connection.command('AUTH LOGIN', [334])
    await connection.command(base64(username), [334], `AUTH LOGIN (${t('nama pengguna')})`)
    await connection.command(base64(password), [235], `AUTH LOGIN (${t('kata sandi')})`)
  } else {
    throw new SmtpError(t('Server SMTP tidak menawarkan AUTH PLAIN atau LOGIN.'))
  }
}

/** Connects, greets, upgrades to TLS when asked, and signs in. The session then sends any number of messages. */
/** `log`, when given, receives the conversation (`C:` client, `S:` server), credentials left out. */
export async function openSmtp(config: SmtpConfig, connect: Connect, timeout = TIMEOUT, log?: string[]): Promise<SmtpSession> {
  log?.push(t('Menghubungi {host}:{port} ({security})', { host: config.host, port: config.port, security: config.security === 'tls' ? t('TLS langsung') : 'STARTTLS' }))
  let socket: SmtpSocket
  try {
    socket = connect({ hostname: config.host, port: config.port }, { secureTransport: config.security === 'tls' ? 'on' : 'starttls', allowHalfOpen: false })
  } catch (error) {
    throw new SmtpError(t('Tidak bisa terhubung ke {host}:{port}: {error}', { host: config.host, port: config.port, error: error instanceof Error ? error.message : String(error) }))
  }
  const connection = new Connection(socket, timeout, log)
  try {
    await connection.expect([220], t('Sapaan server'))
    let caps = capabilities(await connection.command(`EHLO ${config.clientName}`, [250]))
    if (config.security === 'starttls') {
      if (!caps.includes('STARTTLS')) throw new SmtpError(t('Server SMTP tidak mendukung STARTTLS. Pilih TLS langsung atau port lain.'))
      await connection.command('STARTTLS', [220])
      connection.upgrade()
      log?.push(t('TLS aktif'))
      caps = capabilities(await connection.command(`EHLO ${config.clientName}`, [250]))
    }
    if (config.username) await authenticate(connection, caps, config.username, config.password)
  } catch (error) {
    await connection.socket.close().catch(() => {})
    if (error instanceof SmtpError) throw error
    throw new SmtpError(t('Koneksi SMTP gagal: {error}', { error: error instanceof Error ? error.message : String(error) }))
  }

  return {
    async send({ from, to, data }) {
      try {
        await connection.command(`MAIL FROM:<${from}>`, [250])
        await connection.command(`RCPT TO:<${to}>`, [250, 251])
        await connection.command('DATA', [354])
        await connection.write(dotStuff(data), t('<isi email, {length} karakter>', { length: data.length }))
        const reply = await connection.expect([250], t('Isi email'))
        return `${reply.code} ${reply.lines.join(' ')}`.trim()
      } catch (error) {
        // A refused message leaves the session usable for the next one once it is reset.
        if (error instanceof SmtpError && error.code !== null) await connection.command('RSET', [250]).catch(() => {})
        throw error
      }
    },
    async close() {
      await connection.command('QUIT', [221]).catch(() => {})
      await connection.socket.close().catch(() => {})
    },
  }
}
