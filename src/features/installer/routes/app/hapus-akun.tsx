/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { DELETE_PATH } from '@/features/installer/app/DeleteAccount'

/** The short address the public pages use. */
export default function Redirect() { return <Navigate replace to={DELETE_PATH} /> }
