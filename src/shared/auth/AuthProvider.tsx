import { supabase } from '@/shared/supabase/client'
import type { Session, User } from '@supabase/supabase-js'
import {
  ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { Navigate, useLocation } from 'react-router-dom'

type AuthContextValue = {
  session: Session | null
  user: User | null
  loading: boolean
  signOut: () => Promise<void>
  refreshSession: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshSession = useCallback(async () => {
    const { data, error } = await supabase.auth.getSession()
    if (error) {
      console.error('[Auth] Unable to refresh session', error)
      setSession(null)
      setLoading(false)
      return
    }
    setSession(data.session ?? null)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    void refreshSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [refreshSession])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const currentUser = session?.user
    const email = currentUser?.email?.trim().toLowerCase()
    if (!currentUser || !email) return

    const fullName =
      typeof currentUser.user_metadata?.full_name === 'string'
        ? currentUser.user_metadata.full_name.trim()
        : ''

    const updates: Record<string, unknown> = {
      status: 'active',
      auth_user_id: currentUser.id,
      last_sign_in_at: currentUser.last_sign_in_at ?? new Date().toISOString(),
    }

    if (fullName.length > 0) {
      updates.full_name = fullName
    }

    void supabase
      .from('team_members')
      .update(updates)
      .eq('email', email)
      .neq('status', 'suspended')
      .then(({ error }) => {
        if (error) {
          console.error('[Auth] Failed to sync team member status', error)
        }
      })
  }, [session?.user?.id, session?.user?.email, session?.user?.last_sign_in_at])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    if (error) console.error('[Auth] signOut failed', error)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      signOut,
      refreshSession,
    }),
    [loading, refreshSession, session, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}

function AuthLoadingScreen() {
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      <div className="flex flex-col items-center gap-3 text-white/90">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
        <p className="text-[13px] tracking-wide uppercase text-white/60">Initialisation de Sabaya…</p>
      </div>
    </div>
  )
}

export function RequireAuth({ children }: { children: JSX.Element }) {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return <AuthLoadingScreen />
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname || '/desktop' }} />
  }

  return children
}
