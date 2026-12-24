// `QAPage` structured data of a question with an answer (docs/urunjawab/SPEC.md, section 7).
import { questionPath, type Person, type PostView, type QuestionPage } from '../contract'
import { plainText } from '../markdown'

export function qaPage(origin: string, { question, answers }: QuestionPage): object | undefined {
  const published = answers.filter(answer => answer.status === 'published')
  if (question.status !== 'published' || !published.length) return undefined
  const author = (person: Person | null) => person ? { '@type': 'Person', name: person.name, url: `${origin}/u/${person.handle}` } : { '@type': 'Person', name: 'Pengguna dihapus' }
  const common = (post: PostView) => ({ text: plainText(post.body, 5000) || post.body.slice(0, 5000), upvoteCount: post.vote_count, datePublished: post.created_at, author: author(post.author) })
  const answer = (post: PostView) => ({ '@type': 'Answer', ...common(post), url: origin + questionPath(question, post.id) })
  const accepted = published.find(post => post.id === question.accepted_answer_id), others = published.filter(post => post !== accepted)
  return {
    '@context': 'https://schema.org', '@type': 'QAPage',
    mainEntity: {
      '@type': 'Question', name: question.title, ...common(question), answerCount: question.answer_count,
      ...(accepted ? { acceptedAnswer: answer(accepted) } : {}), ...(others.length ? { suggestedAnswer: others.map(answer) } : {}),
    },
  }
}
