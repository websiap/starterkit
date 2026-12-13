/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** With combined areas the home page is /app; /admin holds only the management pages. */
export default function AdminIndex() { return <Navigate to="/admin/settings" replace /> }
