// Makes a one-time admin recovery code, stores it as the deployed Worker's ADMIN_RECOVERY_CODE secret, and prints the
// recovery link. Usage: bun run auth:recovery-code [--hours 1] [--url https://app.example.com]
// The code is `<expiry, Unix seconds>.<random>`; the Worker refuses it after it expires (at most 24 hours ahead) or once
// it was used. Delete the secret afterwards: bunx wrangler secret delete ADMIN_RECOVERY_CODE
const option = (name) => { const index = process.argv.indexOf(name); return index === -1 ? undefined : process.argv[index + 1] }
const hours = Number(option('--hours') ?? 1)
if (!Number.isFinite(hours) || hours <= 0 || hours > 24) throw new Error('--hours must be more than 0 and at most 24.')
const url = option('--url')?.replace(/\/+$/, '')
if (url !== undefined && !/^https?:\/\/[^/\s]+$/.test(url)) throw new Error('--url must be the app origin, like https://app.example.com.')

const random = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
const code = `${Math.floor(Date.now() / 1000 + hours * 3600)}.${random}`

const put = Bun.spawn(['bunx', 'wrangler', 'secret', 'put', 'ADMIN_RECOVERY_CODE'], { stdin: new Blob([code]), stdout: 'inherit', stderr: 'inherit' })
if (await put.exited !== 0) throw new Error('wrangler secret put failed: the code was not stored. Sign in with `bunx wrangler login` and try again.')

console.log(`\nRecovery link (valid ${hours} h, works once; anyone with it can take over an admin account):`)
console.log(`${url ?? '<app address>'}/recover#recovery=${code}`)
console.log('\nAfterwards: bunx wrangler secret delete ADMIN_RECOVERY_CODE')
