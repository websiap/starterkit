import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import type { DraftInfo } from '../../contract'
import { useLinks } from '../links'
import { useSchool } from '../school'

/** "Jadikan draf": a copy of a published or archived timetable that can be changed, opened on the board. */
export function useCopy() {
  const { save } = useSchool(), links = useLinks(), navigate = useNavigate()
  return async ({ id, name }: DraftInfo) => {
    const answer = await save('copyDraft', { id })
    if (!answer) return
    const { result } = answer
    if (result.left) toast.warning(`${result.left} pertemuan tidak ikut, karena data sekolah sudah berubah sejak ${name} terbit.`); else toast.success(`Salinan ${name} siap diubah.`)
    void navigate(links.board(result.id))
  }
}
