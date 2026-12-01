import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  updatePassword,
} from '../services/auth.js'
import { AuthContext } from './authContext.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    async function restoreSession() {
      try {
        const result = await fetchCurrentUser()

        if (active) {
          setUser(result?.user ?? null)
        }
      } catch (error) {
        // A 401 simply means there is no session; anything else leaves the
        // request unauthenticated and surfaced through the login form.
        if (active && error?.status !== 401) {
          setUser(null)
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    restoreSession()

    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (username, password) => {
    const result = await loginUser({ username, password })
    const nextUser = result?.user ?? null

    setUser(nextUser)

    return nextUser
  }, [])

  const logout = useCallback(async () => {
    await logoutUser()
    setUser(null)
  }, [])

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const result = await updatePassword({ currentPassword, newPassword })
    const nextUser = result?.user ?? null

    if (nextUser) {
      setUser(nextUser)
    }

    return nextUser
  }, [])

  const value = useMemo(
    () => ({ user, loading, login, logout, changePassword }),
    [user, loading, login, logout, changePassword],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
