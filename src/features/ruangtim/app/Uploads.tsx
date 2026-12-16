/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import type { FileTarget } from '../contract-tasks'
import { uploadFile } from './tasks'

type Upload = { file: File; status: 'pending' | 'failed' | 'unsent' }

/** Never silently replay a multipart request: an interrupted response may already have stored the file. */
export function useUploads(target: FileTarget, id: number, allowed: boolean) {
  const [rows, setRows] = useState<Upload[]>([])
  const active = useRef(false)
  const generation = useRef(0)
  useEffect(() => {
    setRows(previous => previous.length ? [] : previous)
    return () => { generation.current++; active.current = false }
  }, [target, id, allowed])
  async function send(files: File[], retry?: Upload) {
    if (!allowed || !files.length) return
    if (active.current) { toast.error('Tunggu unggahan sebelumnya selesai.'); return }
    const current = generation.current
    active.current = true
    const batch: Upload[] = files.map(file => ({ file, status: 'pending' }))
    setRows(previous => [...previous.filter(row => row !== retry), ...batch])
    for (const row of batch) {
      const ok = await uploadFile(row.file, target, id)
      if (generation.current !== current) return
      if (!ok) {
        setRows(previous => previous.map(item => item.status === 'pending' ? { ...item, status: item === row ? 'failed' : 'unsent' } : item))
        break
      }
      setRows(previous => previous.filter(item => item !== row))
    }
    active.current = false
  }
  const busy = rows.some(row => row.status === 'pending')
  const feedback = allowed && rows.length > 0 && <ul className="divide-y rounded-lg border">{rows.map((row, index) =>
    <li key={index} className="flex flex-wrap items-center gap-2 p-2 text-sm">
      <div className="min-w-0 flex-1 basis-32"><p className="truncate">{row.file.name}</p>
        <p role="status" className="text-xs text-muted-foreground">{row.status === 'pending' ? 'Mengunggah…' : row.status === 'failed'
          ? 'Belum terkonfirmasi. Periksa daftar sebelum mengunggah lagi.' : 'Belum diunggah.'}</p>
      </div>
      {row.status !== 'pending' && <>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void send([row.file], row)}>{row.status === 'failed' ? 'Unggah lagi' : 'Unggah'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRows(items => items.filter(item => item !== row))}>Tutup</Button>
      </>}
    </li>)}</ul>
  return { busy, send, feedback }
}
