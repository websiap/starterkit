/** @jsxImportSource react */
import { useParams } from 'react-router-dom'
import MailView from '@/features/mailbox/app/MailView'

/** The inbox of one alias. */
export default function Page() {
  return <MailView folder="inbox" aliasId={useParams().id} />
}
