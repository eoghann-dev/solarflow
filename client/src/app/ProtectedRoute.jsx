import { Navigate, Outlet, useLocation } from 'react-router-dom'

import LoadingState from '../components/LoadingState.jsx'
import { useAuth } from './useAuth.js'

export default function ProtectedRoute() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="boot-screen">
        <LoadingState message="Checking your session…" />
      </div>
    )
  }

  if (!user) {
    return <Navigate replace state={{ from: location }} to="/login" />
  }

  return <Outlet />
}
