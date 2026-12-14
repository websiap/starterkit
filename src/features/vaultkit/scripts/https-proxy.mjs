// Dev tool: HTTPS in front of `bun run dev`, because the Bitwarden CLI and apps refuse http:// servers.
//   /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/vk-key.pem -out /tmp/vk-cert.pem -days 7 \
//     -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1
//   bun src/features/vaultkit/scripts/https-proxy.mjs [dev-port=5188] [https-port=9443]
//   NODE_EXTRA_CA_CERTS=/tmp/vk-cert.pem bw config server https://localhost:9443/api/bw
const [devPort = '5188', port = '9443'] = process.argv.slice(2)
Bun.serve({
  port: Number(port),
  tls: { cert: Bun.file('/tmp/vk-cert.pem'), key: Bun.file('/tmp/vk-key.pem') },
  async fetch(req) {
    const url = new URL(req.url)
    const res = await fetch(`http://localhost:${devPort}${url.pathname}${url.search}`, { method: req.method, headers: req.headers, body: req.body, redirect: 'manual' })
    console.log(req.method, url.pathname, res.status)
    return res
  },
})
console.log(`https://localhost:${port} -> http://localhost:${devPort}`)
