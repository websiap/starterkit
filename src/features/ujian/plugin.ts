import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as ai from './ai'
import * as attempts from './attempts'
import * as banks from './banks'
import { isError } from './contract'
import * as exams from './exams'
import * as files from './files'
import { alarm, plan } from './jobs'
import * as live from './live'
import { forgetNotes } from './live'
import * as monitor from './monitor'
import * as participants from './participants'
import { migrations } from './schema'
import * as results from './results'
import * as schedule from './schedule'
import * as sessions from './sessions'
import * as setup from './setup'

/** A method that writes: all of it is saved, or (when it throws) none. */
const change = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) =>
  write(({ sql, storage }: RpcContext, ...args: A) => all(sql, storage, () => run(sql, ...args)))
/** In one transaction; when it throws, nobody hears of what was undone. */
function all<R>(sql: SqlStorage, storage: DurableObjectStorage, run: () => R): R {
  try { return storage.transactionSync(run) } catch (error) { forgetNotes(sql); throw error }
}
/** The same for a write that moves deadlines: the alarm looks again. */
const timed = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) => write((ctx: RpcContext, ...args: A) => { const result = all(ctx.sql, ctx.storage, () => run(ctx.sql, ...args)); if (!isError(result)) plan(ctx); return result })
const look = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) => read(({ sql }: RpcContext, ...args: A) => run(sql, ...args))

const plugin = definePlugin({
  name: 'ujian',
  after: ['auth', 'settings'],
  migrations,
  rowlessTables: ['ujian_logins', 'ujian_login_failures'],
  alarm,
  rpc: {
    ujianHome: look(setup.home),
    ujianSetup: change(setup.saveSetup),
    ujianSampleCreate: change(setup.createSample),
    ujianSampleDelete: change(setup.deleteSample),

    ujianGroups: look(participants.listGroups),
    ujianGroupSave: change(participants.saveGroup),
    ujianGroupDelete: change(participants.deleteGroup),
    ujianParticipants: look(participants.listParticipants),
    ujianCards: look(participants.loginCards),
    ujianParticipantCreate: change(participants.createParticipant),
    ujianParticipantUpdate: change(participants.updateParticipant),
    ujianParticipantPin: change(participants.renewPin),
    ujianParticipantDelete: change(participants.deleteParticipant),
    ujianParticipantsChange: change(participants.changeParticipants),
    ujianParticipantsPreview: look((sql, userId: number, input: Record<string, unknown>) => participants.importParticipants(sql, userId, input, false)),
    ujianParticipantsImport: change((sql, userId: number, input: Record<string, unknown>) => participants.importParticipants(sql, userId, input, true)),

    ujianBanks: look(banks.listBanks),
    ujianBank: look(banks.readBank),
    ujianTags: look(banks.listTags),
    ujianBankCreate: change(banks.createBank),
    ujianBankUpdate: change(banks.updateBank),
    ujianBankCopy: change(banks.copyBank),
    ujianBankDelete: change(banks.deleteBank),
    ujianPassageSave: change(banks.savePassage),
    ujianPassageDelete: change(banks.deletePassage),
    ujianQuestionSave: change(banks.saveQuestion),
    ujianQuestionsImport: change(banks.importQuestions),
    ujianQuestionDelete: change(banks.deleteQuestion),
    ujianQuestionMove: change(banks.moveQuestion),
    ujianQuestionsChange: change(banks.changeQuestions),

    ujianFileAdd: write((ctx: RpcContext, userId: number, file: Parameters<typeof files.addFile>[2]) => {
      const added = files.addFile(ctx.sql, userId, file)
      plan(ctx)
      return added
    }),
    ujianFileDrop: change(files.dropFile),
    ujianBankFile: look(files.bankFile),
    ujianExamFile: look(files.examFile),
    ujianAttemptFile: look(files.attemptFile),

    ujianExams: look(exams.listExams),
    ujianExam: look(schedule.examPage),
    ujianExamCreate: change(exams.createExam),
    ujianExamUpdate: change(exams.updateExam),
    ujianExamAdd: change(exams.addPicks),
    ujianExamArrange: change(exams.arrangePicks),
    ujianExamPublish: change(exams.publishExam),
    ujianExamUnpublish: change(exams.unpublishExam),
    ujianExamArchive: change(exams.archiveExam),
    ujianExamDelete: change(exams.deleteExam),

    ujianStaff: look(schedule.listStaff),
    ujianSessionNotes: look(schedule.sessionNotes),
    ujianSessionCreate: change(sessions.createSession),
    ujianSessionMakeup: change(schedule.makeupSession),
    ujianSessionUpdate: timed(schedule.updateSession), // an earlier end moves the deadlines of those who work
    ujianSessionDelete: change(schedule.deleteSession),
    ujianSessionClose: change(schedule.closeSession),
    ujianSessionWhy: look(schedule.whyNot),

    ujianWatch: look(monitor.watchPage),
    ujianUnlock: change(monitor.unlock),
    ujianDeviceReset: change(monitor.resetDevice),
    ujianMinutesAdd: timed(monitor.addMinutes),
    ujianSubmitFor: change(monitor.submitFor),
    ujianMessage: write((ctx: RpcContext, ...args: [userId: number, session: number, attempt: number | null, text: unknown]) => all(ctx.sql, ctx.storage, () => monitor.sendMessage(ctx, ...args))),
    ujianPause: change(monitor.pauseSession),
    ujianResume: timed(monitor.resumeSession),
    ujianTokenRenew: change(monitor.renewToken),

    ujianResults: look(results.resultsPage),
    ujianReview: look(results.reviewAttempt),
    ujianRecap: look(results.recap),
    ujianAnalysis: look(results.analysis),
    ujianRelease: change(results.releaseExam),
    ujianKeyCorrect: change(results.correctExamKey),
    ujianEssays: look(results.essayPage),
    ujianEssayGrade: change(results.gradeEssays),

    ujianAi: read(ai.aiOn),
    ujianAiBank: read(ai.aiForBank),
    ujianAiEssays: read(ai.aiForEssays),

    ujianLogin: change(participants.login),
    ujianLogout: change(participants.logout),
    ujianMine: look(attempts.mine),
    ujianLink: look(attempts.linkInfo),
    ujianStart: write((ctx: RpcContext, code: unknown, caller: attempts.Caller, input: Record<string, unknown>) => {
      const result = all(ctx.sql, ctx.storage, () => attempts.startAttempt(ctx.sql, code, caller, input))
      if (!isError(result)) plan(ctx, result.id)
      return result
    }),
    ujianTake: change(attempts.resumeAttempt),
    ujianAttempt: look(attempts.readAttempt),
    ujianSave: change(attempts.saveAttempt),
    ujianSubmit: change(attempts.submitAttempt),
  },

  // Live updates (live.ts). Participants' pings are answered by the runtime without waking the object.
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: ({ state, sql }, request) => {
    const { pathname } = new URL(request.url), head = (name: string) => request.headers.get(name)
    const attempt = /^\/api\/ujian\/p\/attempts\/(\d+)\/live$/.exec(pathname), session = /^\/api\/ujian\/sessions\/(\d+)\/live$/.exec(pathname)
    if (attempt) return attempts.listen(state, sql, Number(attempt[1]), { login: head('X-Login'), device: head('X-Device') })
    if (!session) return null
    const id = Number(session[1]), user = Number(head('X-User')), hash = head('X-Session') ?? ''
    return monitor.mayWatch(sql)(user, hash, id) ? live.seatStaff(state, id, user, hash) : Response.json({ error: 'Sesi tidak ditemukan.' }, { status: 404 })
  },
  // Only staff send something: "who", every half minute.
  webSocketMessage: ({ state, sql }, socket) => { live.checkStaff(state, monitor.mayWatch(sql), socket); live.heard(state, socket) },
  webSocketClose: ({ state }, socket, code) => { live.gone(state, socket); try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch { /* already closed */ } },
  webSocketError: ({ state }, socket) => live.gone(state, socket),
  afterWrite: (ctx, method) => {
    live.flush(ctx)
    // Somebody signed out, lost an account, or was taken off a session.
    if (!method.startsWith('ujian') || method === 'ujianSessionUpdate' || method === 'ujianExamDelete' || method === 'ujianSessionDelete') live.checkStaff(ctx.state, monitor.mayWatch(ctx.sql))
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
