/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import type { CommentEntityType, CommentItem } from '../contract'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

export function CommentsPanel({
  entityType,
  entityId,
  title = 'Komentar',
  compact = false,
}: {
  entityType: CommentEntityType
  entityId: number
  title?: string
  compact?: boolean
}) {
  const qc = useQueryClient()
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)

  const url = `/api/alurkerja/comments?entityType=${entityType}&entityId=${entityId}`
  const { data: comments, isLoading } = useQuery<CommentItem[]>({
    queryKey: [url],
    enabled: entityId > 0,
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const trimmed = body.trim()
    if (!trimmed || sending) return
    setSending(true)
    try {
      await request<CommentItem>('/api/alurkerja/comments', 'POST', {
        entityType,
        entityId,
        body: trimmed,
      })
      setBody('')
      void qc.invalidateQueries({ queryKey: [url] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim komentar.')
    } finally {
      setSending(false)
    }
  }

  async function remove(id: number) {
    try {
      await request(`/api/alurkerja/comments/${id}`, 'DELETE')
      void qc.invalidateQueries({ queryKey: [url] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus komentar.')
    }
  }

  return (
    <div className={`space-y-3 rounded-xl border bg-card ${compact ? 'p-4' : 'p-5'}`}>
      <div className="flex items-center gap-2">
        <MessageSquare className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">
          {title} {comments ? <span className="font-normal text-muted-foreground">({comments.length})</span> : null}
        </h3>
      </div>

      {isLoading ? (
        <Skeleton className="h-14 w-full" />
      ) : (comments ?? []).length === 0 ? (
        <p className="text-xs text-muted-foreground">Belum ada komentar. Mulai diskusi di bawah.</p>
      ) : (
        <div className="space-y-2.5">
          {(comments ?? []).map((item) => (
            <div key={item.id} className="rounded-lg border bg-muted/20 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.authorName}</span>
                  <span className="text-xs text-muted-foreground">{formatTime(item.createdAt)}</span>
                </div>
                {item.canDelete && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-destructive"
                    aria-label="Hapus komentar"
                    onClick={() => void remove(item.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm">{item.body}</p>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="space-y-2">
        <Textarea
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Tulis komentar..."
          maxLength={4000}
        />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={sending || !body.trim()}>
            <Send className="size-3.5" />
            {sending ? 'Mengirim…' : 'Kirim komentar'}
          </Button>
        </div>
      </form>
    </div>
  )
}
