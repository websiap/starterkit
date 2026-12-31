/** @jsxImportSource react */
// The school's data for every part of the guided page. A change is one request; its answer has the parts it touched, so
// the page never reads everything again. Changes run one after another, each on the state the one before it left.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { RequestError, queryClient, send } from '@/ui/shared'
import type { Answer, Change, Input, State } from '../contract'

const API = '/api/admin/jadwal'
export const draftKey = ({ id, revision }: { id: number; revision: number }) => [`${API}/draft?id=${id}`, revision]
export const stateKey = (term: number | null) => [term ? `${API}?term=${term}` : API]
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Gagal. Coba lagi.')

export async function post<C extends Change>(name: C, term: number | null, input: Input<C>): Promise<Answer<C>> {
  const response = await send(`${API}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ term, input }) })
  const data = await response.json().catch(() => undefined) as (Answer<C> & { error?: string }) | undefined
  if (!response.ok || !data) throw new RequestError(data?.error ?? 'Permintaan gagal. Coba lagi.', response.status, data ?? {})
  return data
}

type Wanted<C extends Change> = Input<C> | ((state: State) => Input<C>)
export type School = {
  state: State
  /** Runs a change and throws its error. A function gets the latest state, after the changes before it. */
  change: <C extends Change>(name: C, input: Wanted<C>) => Promise<Answer<C>>
  /** The same, with the error as a toast; then it answers undefined. */
  save: <C extends Change>(name: C, input: Wanted<C>, done?: string) => Promise<Answer<C> | undefined>
  saving: boolean
  /** Reads everything again. */
  refresh: () => Promise<unknown>
}
const Context = createContext<School | null>(null)
export const useSchool = () => useContext(Context)!

/** Shows a published timetable with the data it was published with, instead of the data of now. Nothing inside changes data. */
export const Frozen = ({ snapshot, children }: { snapshot: State; children: ReactNode }) => <Context value={{ ...useSchool(), state: snapshot }}>{children}</Context>

export const useSchoolState = (term: number | null) => useQuery<State>({ queryKey: stateKey(term), staleTime: 60_000 })

export function SchoolProvider({ term, state, children }: { term: number | null; state: State; children: ReactNode }) {
  const [waiting, setWaiting] = useState(0), last = useRef<Promise<unknown>>(Promise.resolve())
  const key = stateKey(term)
  const change: School['change'] = (name, input) => {
    setWaiting(n => n + 1)
    const run = last.current.then(async () => {
      await queryClient.cancelQueries({ queryKey: key }) // an answer on its way would be older than this change
      const now = queryClient.getQueryData<State>(key) ?? state
      const answer = await post(name, now.term, typeof input === 'function' ? input(now) : input)
      queryClient.setQueryData<State>(key, old => (old ? { ...old, ...answer.state } : old))
      // Teachers, classes, and patterns belong to every term, so what is kept of other terms is out of date.
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => (queryKey[0] === API || String(queryKey[0]).startsWith(`${API}?`)) && queryKey[0] !== key[0], refetchType: 'none' })
      await new Promise(resolve => setTimeout(resolve)) // the page has the new state before the caller goes on
      return answer
    }).finally(() => setWaiting(n => n - 1))
    last.current = run.catch(() => {})
    return run
  }
  const save: School['save'] = async (name, input, done) => {
    try { const answer = await change(name, input); if (done) toast.success(done); return answer } catch (error) { toast.error(messageOf(error)) }
  }
  useEffect(() => {
    if (!waiting) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [waiting])
  return <Context value={{ state, change, save, saving: waiting > 0, refresh: () => queryClient.invalidateQueries({ queryKey: key }) }}>{children}</Context>
}
