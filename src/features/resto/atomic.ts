import type { RestoError } from './contract'

type Storage = Pick<DurableObjectStorage, 'transactionSync'>

/** Thrown inside a transaction to undo its writes and answer `result`. */
class Rollback { constructor(readonly result: RestoError) {} }

/**
 * Runs `run` in one transaction and undoes every write when it answers an error, so actions composed of several
 * steps (settle then submit, product then menu entries) never leave a half-done change behind.
 */
export function atomically<T>(storage: Storage, run: () => T | RestoError): T | RestoError {
  try {
    return storage.transactionSync(() => {
      const result = run()
      if (result && typeof result === 'object' && 'error' in result) throw new Rollback(result as RestoError)
      return result
    })
  } catch (error) {
    if (error instanceof Rollback) return error.result
    throw error
  }
}
