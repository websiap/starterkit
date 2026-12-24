import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as attempts from './attempts'
import * as banks from './banks'
import { isError } from './contract'
import * as exams from './exams'
import * as files from './files'
import { alarm, plan } from './jobs'
import * as participants from './participants'
import { migrations } from './schema'
import * as sessions from './sessions'
import * as setup from './setup'

/** A method that writes: all of it is saved, or (when it throws) none. */
const change = <A extends unknown[], R>(run: (sql: SqlStorage, ...args: A) => R) =>
  write(({ sql, storage }: RpcContext, ...args: A) => storage.transactionSync(() => run(sql, ...args)))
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

    ujianGroupCreate: change(participants.createGroup),
    ujianParticipantCreate: change(participants.createParticipant),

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

    ujianExamCreate: change(exams.createExam),
    ujianExamUpdate: change(exams.updateExam),
    ujianExamAdd: change(exams.addPicks),
    ujianExamPublish: change(exams.publishExam),

    ujianSessionCreate: change(sessions.createSession),

    ujianLogin: change(participants.login),
    ujianLogout: change(participants.logout),
    ujianMine: look(attempts.mine),
    ujianLink: look(attempts.linkInfo),
    ujianStart: write((ctx: RpcContext, code: unknown, caller: attempts.Caller, input: Record<string, unknown>) => {
      const result = ctx.storage.transactionSync(() => attempts.startAttempt(ctx.sql, code, caller, input))
      if (!isError(result)) plan(ctx, result.id)
      return result
    }),
    ujianAttempt: look(attempts.readAttempt),
    ujianSave: change(attempts.saveAttempt),
    ujianSubmit: change(attempts.submitAttempt),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
