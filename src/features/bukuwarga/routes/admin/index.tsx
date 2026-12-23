/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// The two areas read as one app; its home is /app.
export default function Admin() { return <Navigate to="/app" replace /> }
