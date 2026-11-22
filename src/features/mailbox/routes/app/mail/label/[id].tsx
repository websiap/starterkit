/** @jsxImportSource react */
import { useParams } from 'react-router-dom'
import MailView from '@/features/mailbox/app/MailView'

/** The mail with one label (archived included, the trash not). */
export default function Page() {
  return <MailView folder="inbox" labelId={useParams().id} />
}
