import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROJECT, roleLabel, roleTitle } from '@/app.config'

// ProjectConfig `roleLabels`, whatever this project sets.
const own = PROJECT.roleLabels
beforeEach(() => { delete PROJECT.roleLabels })
afterEach(() => { if (own === undefined) delete PROJECT.roleLabels; else PROJECT.roleLabels = own })

describe('role names', () => {
  it('are the starter’s without roleLabels: lower case in a sentence, a capital standing alone', () => {
    expect([roleLabel('admin'), roleLabel('member')]).toEqual(['admin', 'member'])
    expect([roleTitle('admin'), roleTitle('member')]).toEqual(['Admin', 'Member'])
  })

  it('are the project’s as written, and the starter’s for a role it does not name', () => {
    PROJECT.roleLabels = { member: 'Tim CS' }
    expect([roleLabel('member'), roleTitle('member')]).toEqual(['Tim CS', 'Tim CS'])
    expect([roleLabel('admin'), roleTitle('admin')]).toEqual(['admin', 'Admin'])
  })
})
