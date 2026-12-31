import { useSearchParams } from 'react-router-dom'
import { stepsOf, type StepId } from '../../data'
import { useSchool } from '../school'

/** The open step, from the address, else the first that is not done; and how to go to another. */
export function useStep(): [StepId, (step: StepId) => void] {
  const { state } = useSchool(), [params, setParams] = useSearchParams(), steps = stepsOf(state)
  const wanted = steps.find(({ id }) => id === params.get('langkah'))
  return [(wanted ?? steps.find(({ state }) => state !== 'done') ?? steps.at(-1)!).id, step => { setParams(now => { now.set('langkah', step); return now }); window.scrollTo(0, 0) }]
}
