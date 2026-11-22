import { ASSET_CLEANUP } from './media'
import { UNIQUE_ALLOCATION_RELEASE } from './payments'
import { FOLLOWUP_SCAN, SCHEDULE_SCAN } from './followup'
import { CONVERSION_PUSH } from './tracking'
import type { JobKind } from './jobs'

// Every kind of job the alarm runs. A phase that adds work defines its kind next to its rules (`payments.ts`) and
// lists it here. Removing a kind makes its queued jobs fail as unknown kinds: cancel or finish them first.
export const JOB_KINDS: readonly JobKind[] = [ASSET_CLEANUP, UNIQUE_ALLOCATION_RELEASE, FOLLOWUP_SCAN, SCHEDULE_SCAN, CONVERSION_PUSH]
