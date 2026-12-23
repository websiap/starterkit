import { expect, it } from 'vitest'
import plugin from './plugin'
import { FORBIDDEN, HIDDEN, NO_ROLE, STAFF_ROLES, isError, type Role } from './contract'
import { MONTH, TODAY, db, everyRole, world } from './test-support'

// TC-01: every RPC method, who may call it, and what the others get. A method missing here fails the test.
type Rule = { args: unknown[]; allow: Role[]; /** Roles that see the area but may not change it: 403 instead of 404. */ see?: Role[] }
const every: Role[] = ['admin', ...STAFF_ROLES]
const not = (...roles: Role[]) => every.filter(role => !roles.includes(role))
const HOUSES = { allow: ['admin', 'ketua', 'sekretaris'] as Role[], see: ['bendahara'] as Role[] }
const ADMIN = { allow: ['admin'] as Role[], see: [...STAFF_ROLES] as Role[] }
const DUES = { allow: ['admin', 'bendahara'] as Role[], see: ['ketua', 'sekretaris', 'pengawas'] as Role[] }
const LETTERS: Role[] = ['admin', 'ketua', 'sekretaris']
const DECIDE = { allow: ['admin', 'ketua'] as Role[], see: ['sekretaris'] as Role[] }
const MISSING = 9999

const RULES: Record<string, Rule> = {
  bukuwargaHome: { args: [], allow: every },
  bukuwargaSetupSkip: { args: [{}], ...ADMIN },
  bukuwargaAuditList: { args: [''], allow: every },
  bukuwargaStaffList: { args: [], ...ADMIN },
  bukuwargaStaffSet: { args: [MISSING, { role: 'ketua' }], ...ADMIN },
  bukuwargaHouseList: { args: [''], allow: not('pengawas') },
  bukuwargaHouseGet: { args: [MISSING], allow: not('pengawas') },
  bukuwargaHouseCreate: { args: [{}], ...HOUSES },
  bukuwargaHouseUpdate: { args: [MISSING, {}], ...HOUSES },
  bukuwargaHouseArchive: { args: [MISSING, true], ...HOUSES },
  bukuwargaHouseDelete: { args: [MISSING], ...HOUSES },
  bukuwargaHouseCode: { args: [MISSING], allow: ['admin', 'bendahara'] },
  bukuwargaHouseImportPreview: { args: [[]], ...HOUSES },
  bukuwargaHouseImport: { args: [[]], ...HOUSES },
  bukuwargaDuesTypeList: { args: [], allow: every },
  bukuwargaDuesTypeCreate: { args: [{}], ...DUES },
  bukuwargaDuesTypeUpdate: { args: [MISSING, {}], ...DUES },
  bukuwargaDuesTypeDelete: { args: [MISSING], ...DUES },
  bukuwargaDuesRateSet: { args: [MISSING, {}], ...DUES },
  bukuwargaDuesRateDelete: { args: [MISSING, '2030-01'], ...DUES },
  bukuwargaExemptionSave: { args: [MISSING, {}], ...DUES },
  bukuwargaExemptionDelete: { args: [MISSING, MISSING], ...DUES },
  bukuwargaHouseBilling: { args: [MISSING, {}], ...DUES },
  bukuwargaHouseDues: { args: [MISSING], allow: every },
  bukuwargaDuesGrid: { args: [''], allow: every },
  bukuwargaPay: { args: [{}], ...DUES },
  bukuwargaPaymentVoid: { args: [MISSING, {}], ...DUES },
  bukuwargaPaymentList: { args: [''], allow: every },
  bukuwargaCash: { args: [], allow: every },
  bukuwargaEntryList: { args: [''], allow: every },
  bukuwargaEntryCreate: { args: [{}], ...DUES },
  bukuwargaEntryVoid: { args: [MISSING, {}], ...DUES },
  bukuwargaOpeningSet: { args: [{}], ...DUES },
  bukuwargaCategoryList: { args: [], allow: every },
  bukuwargaCategorySave: { args: [{}], ...DUES },
  bukuwargaReport: { args: [MONTH], allow: every },
  bukuwargaMonthClose: { args: [MONTH], ...DUES },
  bukuwargaMonthReopen: { args: [MONTH, {}], ...ADMIN },
  bukuwargaBilling: { args: [], allow: every },
  bukuwargaHouseBilled: { args: [MISSING], ...DUES },
  bukuwargaLinkGet: { args: [], allow: every },
  bukuwargaLinkSave: { args: [{}], ...ADMIN },
  bukuwargaLinkReplace: { args: [], ...ADMIN },
  bukuwargaEntryPhoto: { args: [MISSING, { key: 'x', type: 'image/png', size: 1 }], ...DUES },
  bukuwargaProofList: { args: ['', false], allow: ['admin', 'ketua', 'bendahara'] },
  bukuwargaProofApprove: { args: [MISSING, {}], allow: ['admin', 'bendahara'], see: ['ketua'] },
  bukuwargaProofReject: { args: [MISSING, {}], allow: ['admin', 'bendahara'], see: ['ketua'] },
  bukuwargaAnnouncementList: { args: [], allow: not('pengawas') },
  bukuwargaAnnouncementSave: { args: [{}], ...HOUSES },
  bukuwargaAnnouncementDelete: { args: [MISSING], ...HOUSES },
  bukuwargaEventList: { args: [], allow: not('pengawas') },
  bukuwargaEventSave: { args: [{}], ...HOUSES },
  bukuwargaEventDelete: { args: [MISSING], ...HOUSES },
  bukuwargaLetterList: { args: [''], allow: LETTERS },
  bukuwargaLetterCreate: { args: [{}], allow: LETTERS },
  bukuwargaLetterApprove: { args: [MISSING], ...DECIDE },
  bukuwargaLetterReject: { args: [MISSING, {}], ...DECIDE },
  bukuwargaLetterGet: { args: [MISSING], allow: LETTERS },
  bukuwargaSignatureGet: { args: [], allow: LETTERS },
  bukuwargaSignatureSet: { args: [{ key: 'y', type: 'image/png', size: 1 }], ...DECIDE },
  bukuwargaSignatureRemove: { args: [], ...DECIDE },
  bukuwargaRondaList: { args: [], allow: not('pengawas') },
  bukuwargaRondaSave: { args: [{}], ...HOUSES },
  bukuwargaRondaDelete: { args: [MISSING], ...HOUSES },
  bukuwargaRondaNight: { args: [MISSING, TODAY], allow: not('pengawas') },
  bukuwargaRondaAttend: { args: [MISSING, {}], ...HOUSES },
  bukuwargaRondaRecap: { args: [TODAY, TODAY], allow: not('pengawas') },
}
/** Methods without a signed-in officer, tested where they are used. */
const OPEN = ['bukuwargaMe', 'bukuwargaReceipt', 'bukuwargaLinkPage', 'bukuwargaHouseLogin', 'bukuwargaHouseLogout', 'bukuwargaHouseView', 'bukuwargaFile', 'bukuwargaHouseFile', 'bukuwargaFilesUnknown', 'bukuwargaProofSend', 'bukuwargaLetterRequest', 'bukuwargaHouseLetter']

it('TC-01: every method lets in the roles of SPEC 2 and nobody else', async () => {
  const { adminId } = await world()
  const ids = await everyRole(adminId)
  expect(Object.keys(plugin.rpc).filter(name => !OPEN.includes(name)).sort()).toEqual(Object.keys(RULES).sort())
  const wrong: string[] = []
  for (const [method, rule] of Object.entries(RULES)) {
    for (const role of [...every, 'none'] as const) {
      const result = await (db() as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[method]!(ids[role], ...rule.args)
      const got = isError(result) && [FORBIDDEN, HIDDEN, NO_ROLE].some(denied => denied.error === result.error) ? result.error : 'allowed'
      const expected = role === 'none' ? NO_ROLE.error : rule.allow.includes(role) ? 'allowed' : rule.see?.includes(role) ? FORBIDDEN.error : HIDDEN.error
      if (got !== expected) wrong.push(`${method} as ${role}: ${got}, expected ${expected}`)
    }
  }
  expect(wrong).toEqual([])
})

it('TC-01: an account without a role learns only that', async () => {
  const w = await world()
  const guest = await w.officer(null)
  expect((await w.ok<{ role: null }>('GET', '/me', undefined, guest.cookie)).role).toBeNull()
  expect(await w.api('GET', '/houses', undefined, guest.cookie)).toEqual({ status: 403, data: { error: 'Akun Anda belum diberi peran.' } })
})
