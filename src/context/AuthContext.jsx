import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../services/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  async function refresh() {
    try {
      const data = await api('/api/auth/me')
      setSession(data)
    } catch {
      setSession(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    const onExpired = () => setSession(null)
    window.addEventListener('auth:expired', onExpired)
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  const value = useMemo(() => ({
    session,
    loading,
    user: session?.user || null,
    actor: session?.actor || null,
    actingContext: session?.actingContext || null,
    branches: session?.branches || [],
    settings: session?.settings || null,
    isActing: Boolean(session?.actingContext),
    async login(email, password) {
      await api('/api/auth/login', { method: 'POST', body: { email, password } })
      await refresh()
    },
    async logout() {
      await api('/api/auth/logout', { method: 'POST' })
      setSession(null)
    },
    async accessAccount(userId, branchId) {
      await api('/api/auth/access-account', { method: 'POST', body: { userId, branchId } })
      await refresh()
    },
    async returnAdmin() {
      await api('/api/auth/return-admin', { method: 'POST' })
      await refresh()
    },
    can(permission) {
      if (!session?.user) return false
      return session.user.permissions.includes(permission)
    },
    /** True only when the effective session role is Super Admin (not while acting as another account). */
    isSuperAdmin: session?.user?.roleKey === 'SUPER_ADMIN' && !session?.actingContext,
    refresh,
  }), [session, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
