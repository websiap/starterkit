/** @jsxImportSource react */
// Shared by the island's screens (CourseBox, LessonBox): the member API, the course state, and the progress bar.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { CourseState } from '../contract'

export type IslandData = {
  course: { id: number; slug: string }
  lessons: { id: number; slug: string }[]
  lesson?: { id: number }
  next?: string | null
}

export class SignedOut extends Error {}

/** JSON to and from the member API. Throws SignedOut on 401 and an Error with the server's message otherwise. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  // Every write is JSON (the API refuses other bodies), even one that sends nothing.
  const write = method !== 'GET'
  const response = await fetch(path, { method, credentials: 'same-origin', headers: write ? { 'Content-Type': 'application/json' } : {}, body: write ? JSON.stringify(body ?? {}) : undefined })
  if (response.status === 401) throw new SignedOut()
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'Terjadi kesalahan. Coba lagi.')
  return data
}

/** The member's state in the course: undefined while loading, 'signed-out', or the state. */
export function useCourseState(courseId: number) {
  const [state, setState] = useState<CourseState | 'signed-out' | undefined>()
  useEffect(() => {
    api<CourseState>(`/api/lms/courses/${courseId}/state`).then(setState).catch((error) => {
      if (error instanceof SignedOut) setState('signed-out')
      else { setState({ enrolled: false, completed: [] }); toast.error(error instanceof Error ? error.message : String(error)) }
    })
  }, [courseId])
  // Tick the completed lessons in the server-rendered curriculum list.
  useEffect(() => {
    const done = new Set(state && state !== 'signed-out' ? state.completed : [])
    document.querySelectorAll<HTMLElement>('[data-lesson]').forEach((link) => link.querySelector('[data-done]')?.classList.toggle('hidden', !done.has(Number(link.dataset.lesson))))
  }, [state])
  return [state, setState] as const
}

export const loginHref = () => `/login?${new URLSearchParams({ next: location.pathname })}`

/** The first lesson not completed (the first lesson when all are done). */
export function resumeSlug(data: IslandData, completed: number[]): string | undefined {
  const done = new Set(completed)
  return (data.lessons.find((lesson) => !done.has(lesson.id)) ?? data.lessons[0])?.slug
}

export function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.round((done / total) * 100) : 0
  return <div className="space-y-1.5">
    <div className="flex justify-between text-sm"><span className="font-medium">Progres</span><span className="tabular-nums text-muted-foreground">{done} / {total} · {percent}%</span></div>
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Progres kursus">
      <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
    </div>
  </div>
}
