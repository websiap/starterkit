import PostalMime, { type Address, type Email } from 'postal-mime'
import { database } from '@/server/db'
import { MAX_BODY_TEXT, MAX_SUBJECT, snippetOf, splitRecipient, type IncomingAttachment } from './contract'
import { countRemoteImages, htmlToText, stripActiveContent } from './html'

// The Worker's email handler (the plugin's `email` hook): runs in the Worker, not in the Durable Object, and changes
// the database only through RPC methods. The steps follow docs/mailbox/SPEC.md "Inbound mail".

const firstMailbox = (address: Address | undefined) => (address?.group ? address.group[0] : address)

export async function receive(message: ForwardableEmailMessage, env: Cloudflare.Env): Promise<void> {
  const recipient = splitRecipient(message.to)
  if (!recipient) return message.setReject('Address not found')
  const db = database(env)
  const resolved = await db.mailboxResolveRecipient(recipient.local, recipient.domain)
  if (!resolved.ok) return message.setReject(resolved.reason)

  // The raw message first: if parsing fails, the original is still there to download.
  const id = crypto.randomUUID()
  const prefix = `${resolved.userId}/${id}`
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer())
  const rawKey = `${prefix}/raw.eml`
  await env.MAIL.put(rawKey, raw, { httpMetadata: { contentType: 'message/rfc822' } })

  let parsed: Email | null = null
  try {
    parsed = await PostalMime.parse(raw)
  } catch (error) {
    console.error('mailbox: could not parse message', id, error)
  }

  // Without a parse, the row is built from the envelope and the headers Email Routing already read.
  const from = firstMailbox(parsed?.from)
  const html = parsed?.html ? stripActiveContent(parsed.html) : ''
  const bodyText = (parsed?.text?.trimEnd() || htmlToText(html)).slice(0, MAX_BODY_TEXT)
  let htmlKey: string | null = null
  if (html) {
    htmlKey = `${prefix}/body.html`
    await env.MAIL.put(htmlKey, html, { httpMetadata: { contentType: 'text/html; charset=utf-8' } })
  }
  const attachments: IncomingAttachment[] = []
  for (const part of parsed?.attachments ?? []) {
    const fileId = crypto.randomUUID()
    const key = `${prefix}/att/${fileId}`
    const content = typeof part.content === 'string' ? new TextEncoder().encode(part.content) : part.content
    await env.MAIL.put(key, content, { httpMetadata: { contentType: part.mimeType || 'application/octet-stream' } })
    attachments.push({
      id: fileId, key, filename: (part.filename || 'lampiran').slice(0, 255), contentType: part.mimeType || 'application/octet-stream',
      size: content.byteLength, contentId: (part.contentId ?? '').replace(/^<|>$/g, ''),
    })
  }

  const stored = await db.mailboxStoreEmail({
    id,
    aliasId: resolved.aliasId,
    messageId: parsed?.messageId ?? message.headers.get('message-id'),
    fromAddress: (from?.address || message.from).toLowerCase(),
    fromName: from?.name ?? '',
    toAddress: message.to.toLowerCase(),
    subject: (parsed?.subject ?? message.headers.get('subject') ?? '').trim().slice(0, MAX_SUBJECT),
    bodyText,
    snippet: snippetOf(bodyText),
    rawKey,
    htmlKey,
    sizeBytes: message.rawSize || raw.byteLength,
    receivedAt: Math.floor(Date.now() / 1000),
    blockedImages: countRemoteImages(html),
    attachments,
  })
  // The alias was deleted while this message was parsed: nobody owns it, so its files go too.
  if (stored === null) await env.MAIL.delete([rawKey, ...(htmlKey ? [htmlKey] : []), ...attachments.map(file => file.key)])
}
