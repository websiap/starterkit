// Single-tab WebSocket client for AlurKerja live invalidation events.
// Events carry short descriptors only; React Query refetches authorized data through HTTP APIs.

import { useEffect, useSyncExternalStore } from 'react'
import { queryClient } from '@/ui/shared'
import type { NotificationsPayload } from '../contract'
import type { LiveEvent } from '../realtime'

export type LiveStatus = 'connecting' | 'online' | 'offline' | 'ended'

let status: LiveStatus = 'connecting'
const listeners = new Set<() => void>()

function setStatus(next: LiveStatus) {
  if (status === next) return
  status = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLiveStatus = () => useSyncExternalStore(subscribe, () => status)

function invalidatePrefix(prefix: string) {
  void queryClient.invalidateQueries({
    predicate: (query) => typeof query.queryKey[0] === 'string' && query.queryKey[0].startsWith(prefix),
  })
}

function handleEvent(event: LiveEvent) {
  switch (event.t) {
    case 'ready':
      setStatus('online')
      return
    case 'run':
      invalidatePrefix(`/api/alurkerja/runs/${event.runId}`)
      invalidatePrefix('/api/alurkerja/runs')
      invalidatePrefix('/api/alurkerja/my-work')
      invalidatePrefix('/api/alurkerja/reports')
      return
    case 'page':
      invalidatePrefix(`/api/alurkerja/pages/${event.pageId}`)
      invalidatePrefix('/api/alurkerja/pages')
      return
    case 'comments':
      invalidatePrefix(`/api/alurkerja/comments?entityType=${event.entityType}&entityId=${event.entityId}`)
      return
    case 'dataset':
      invalidatePrefix(`/api/alurkerja/datasets/${event.dataSetId}`)
      invalidatePrefix('/api/alurkerja/datasets')
      invalidatePrefix('/api/alurkerja/runs/')
      return
    case 'library':
      invalidatePrefix('/api/alurkerja/library')
      invalidatePrefix('/api/alurkerja/workflows')
      return
    case 'notifications':
      queryClient.setQueryData<NotificationsPayload>(['/api/alurkerja/notifications'], (old) =>
        old ? { ...old, unread: event.unread } : old,
      )
      invalidatePrefix('/api/alurkerja/notifications')
      return
    case 'me':
      invalidatePrefix('/api/alurkerja/me')
      invalidatePrefix('/api/alurkerja/my-work')
      return
  }
}

const PING_MS = 30_000
const MAX_DELAY_MS = 30_000

/** Connects the live WebSocket while mounted (mounted once in `NotificationBell`). */
export function useLive(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof WebSocket === 'undefined') return
    let stopped = false
    let socket: WebSocket | undefined
    let retryTimer: number | undefined
    let pingTimer: number | undefined
    let attempts = 0
    let connectedBefore = false

    const connect = () => {
      setStatus('connecting')
      const url = new URL('/api/alurkerja/live', window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)

      socket.onopen = () => {
        if (connectedBefore || attempts > 0) {
          invalidatePrefix('/api/alurkerja/')
        }
        connectedBefore = true
        attempts = 0
        pingTimer = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send('ping')
        }, PING_MS)
      }

      socket.onmessage = (message) => {
        if (stopped || message.data === 'pong') return
        try {
          handleEvent(JSON.parse(String(message.data)) as LiveEvent)
        } catch {
          // Ignore unexpected payloads
        }
      }

      socket.onerror = () => socket?.close()

      socket.onclose = (event) => {
        window.clearInterval(pingTimer)
        if (stopped) return
        if (event.code === 4001) {
          setStatus('ended')
          window.location.assign('/login')
          return
        }
        setStatus('offline')
        const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempts++) * (0.75 + Math.random() / 2)
        retryTimer = window.setTimeout(connect, delay)
      }
    }

    const wake = () => {
      if (document.visibilityState !== 'visible' || stopped) return
      if (socket?.readyState === WebSocket.CLOSED && status !== 'ended') {
        window.clearTimeout(retryTimer)
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)

    return () => {
      stopped = true
      window.clearTimeout(retryTimer)
      window.clearInterval(pingTimer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      socket?.close()
    }
  }, [enabled])
}
