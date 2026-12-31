import { toast } from 'sonner'
import { queryClient } from '@/ui/shared'
import type { Draft, DraftInfo } from '../../contract'
import { byId } from '../../data'
import { compile, open } from '../../rules'
import { draftKey, useSchool } from '../school'

/** "Unduh Excel": makes the file here, in the browser, from any timetable. */
export function useExcel() {
  const { state: now } = useSchool()
  return async (info: DraftInfo) => {
    try {
      const [{ placements, snapshot }, { sheetsOf }, { xlsxFile }] = await Promise.all([queryClient.fetchQuery<Draft>({ queryKey: draftKey(info), staleTime: Infinity }), import('./sheets'), import('./xlsx-write')])
      const state = snapshot ?? now, file = new Blob([xlsxFile(sheetsOf(state, open(compile(state), placements)))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const name = ['Jadwal', state.about.school, byId(state.terms, state.term)?.name, info.status !== 'published' && `(${info.name})`].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]/g, '-')
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: `${name}.xlsx` })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal membuat berkas. Coba lagi.') }
  }
}
