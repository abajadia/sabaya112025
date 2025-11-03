import { useAuth } from '@/shared/auth/AuthProvider'
import { supabase } from '@/shared/supabase/client'
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

type Mode = 'login' | 'forgot' | 'set-password'

type Banner = { tone: 'success' | 'error' | 'info'; message: string }

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { session, loading: authLoading, refreshSession } = useAuth()

  const redirectTo = useMemo(() => {
    const state = location.state as { from?: string } | undefined
    return state?.from && typeof state.from === 'string' ? state.from : '/desktop'
  }, [location.state])

  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [forgotEmail, setForgotEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [banner, setBanner] = useState<Banner | null>(null)
  const [linkProcessing, setLinkProcessing] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [prefilledEmail, setPrefilledEmail] = useState<string>('')
  const [linkType, setLinkType] = useState<'invite' | 'recovery' | null>(null)
  const processedLinkRef = useRef(false)
  const holdRedirectRef = useRef(false)

  const redirectBase = useMemo(() => {
    const env = import.meta.env.VITE_AUTH_INVITE_REDIRECT?.trim()
    if (env && env.length) return env
    if (typeof window !== 'undefined') return `${window.location.origin.replace(/\/$/, '')}/login`
    return 'http://localhost:3000/login'
  }, [])

  useEffect(() => {
    if (prefilledEmail) {
      setEmail(prefilledEmail)
      setForgotEmail(prefilledEmail)
    }
  }, [prefilledEmail])

  useEffect(() => {
    if (authLoading) return
    if (mode === 'set-password') return
    if (linkProcessing) return
    if (holdRedirectRef.current) return
    if (session) {
      navigate(redirectTo, { replace: true })
    }
  }, [authLoading, session, mode, linkProcessing, navigate, redirectTo])

  useEffect(() => {
    const queryParams = new URLSearchParams(location.search)
    const hashString = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash
    const hashParams = new URLSearchParams(hashString)

    const incomingEmail =
      queryParams.get('email') ?? queryParams.get('invited_email') ?? hashParams.get('email') ?? hashParams.get('invited_email')
    if (incomingEmail) setPrefilledEmail(incomingEmail)

    const typeParam =
      queryParams.get('type') ??
      queryParams.get('event') ??
      hashParams.get('type') ??
      hashParams.get('event')
    const tokenParam =
      queryParams.get('code') ??
      queryParams.get('token') ??
      hashParams.get('code') ??
      hashParams.get('token')

    const errorParam = hashParams.get('error')
    const errorDescription = hashParams.get('error_description')
    if (errorParam && errorDescription) {
      setLinkError(decodeURIComponent(errorDescription.replace(/\+/g, ' ')))
    }

    if (processedLinkRef.current) return
    if (!tokenParam || !typeParam) return
    if (typeParam !== 'invite' && typeParam !== 'recovery') return

    processedLinkRef.current = true
    holdRedirectRef.current = true
    setLinkProcessing(true)
    setLinkError(null)
    setMode('set-password')
    setLinkType(typeParam as 'invite' | 'recovery')

    ;(async () => {
      const { data, error } = await supabase.auth.exchangeCodeForSession(tokenParam)
      if (error) {
        console.error('[Auth] Failed to exchange code for session', error)
        setLinkError("Lien invalide ou expiré. Demandez un nouvel e-mail d'invitation ou de réinitialisation.")
        setMode('login')
        setLinkType(null)
        holdRedirectRef.current = false
        setLinkProcessing(false)
        return
      }

      await refreshSession()
      setPrefilledEmail(data.session?.user?.email ?? incomingEmail ?? '')
      if (typeof window !== 'undefined') {
        const cleanUrl = window.location.pathname + window.location.search
        window.history.replaceState({}, document.title, cleanUrl)
      }
      setLinkProcessing(false)
    })().catch((error) => {
      console.error('[Auth] Unexpected error while processing invitation/reset link', error)
      setLinkError("Une erreur inattendue s'est produite. Veuillez demander un nouveau lien.")
      setMode('login')
      setLinkType(null)
      holdRedirectRef.current = false
      setLinkProcessing(false)
    })
  }, [location.hash, location.search, refreshSession])

  function resetFormState(nextMode: Mode) {
    setMode(nextMode)
    setBanner(null)
    setLinkError(null)
    setPassword('')
    setNewPassword('')
    setConfirmPassword('')
    if (nextMode === 'login') {
      setForgotEmail(prefilledEmail || email)
      holdRedirectRef.current = false
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setBanner(null)
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        setBanner({
          tone: 'error',
          message:
            error.message === 'Invalid login credentials'
              ? 'Identifiants incorrects. Vérifiez votre e-mail et votre mot de passe.'
              : error.message,
        })
        return
      }
      if (!data.session) {
        await refreshSession()
      }
      navigate(redirectTo, { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setBanner(null)
    try {
      const targetEmail = forgotEmail.trim()
      if (!targetEmail) {
        setBanner({ tone: 'error', message: 'Indiquez une adresse e-mail valide.' })
        return
      }
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: redirectBase,
      })
      if (error) {
        setBanner({ tone: 'error', message: error.message })
        return
      }
      setBanner({
        tone: 'success',
        message: 'Un e-mail de réinitialisation vient de vous être envoyé. Vérifiez votre boîte de réception.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || linkProcessing) return
    setSubmitting(true)
    setBanner(null)
    try {
      if (!newPassword || newPassword.length < 8) {
        setBanner({ tone: 'error', message: 'Choisissez un mot de passe d’au moins 8 caractères.' })
        return
      }
      if (newPassword !== confirmPassword) {
        setBanner({ tone: 'error', message: 'Les deux mots de passe ne correspondent pas.' })
        return
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        setBanner({ tone: 'error', message: error.message })
        return
      }
      await refreshSession()
      setBanner({
        tone: 'success',
        message:
          linkType === 'invite'
            ? 'Mot de passe défini. Bienvenue !'
            : 'Mot de passe mis à jour avec succès.',
      })
      holdRedirectRef.current = false
      navigate(redirectTo, { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    mode === 'set-password'
      ? linkType === 'invite'
        ? 'Définissez votre mot de passe'
        : 'Réinitialisez votre mot de passe'
      : mode === 'forgot'
        ? 'Réinitialiser le mot de passe'
        : 'Connexion Sabaya'

  const subtitle =
    mode === 'set-password'
      ? linkType === 'invite'
        ? 'Bienvenue ! Créez votre mot de passe pour accéder au bureau Sabaya.'
        : 'Saisissez un nouveau mot de passe pour votre compte Sabaya.'
      : mode === 'forgot'
        ? 'Entrez votre e-mail professionnel pour recevoir un lien de réinitialisation.'
        : "Accédez au bureau virtuel Sabaya en utilisant votre e-mail d'équipe Supabase."

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-4 py-12 text-slate-100">
      <div className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-10">
        <div className="text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 shadow-lg backdrop-blur">
            <span className="msr msr-thin text-[24px] text-blue-200">
              {mode === 'set-password' ? 'lock_open_right' : 'lock'}
            </span>
          </div>
          <h1 className="mt-4 text-[22px] font-semibold tracking-tight text-white">{title}</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-white/60">{subtitle}</p>
        </div>

        <div className="w-full space-y-4 rounded-3xl border border-white/10 bg-white/8 p-6 shadow-2xl shadow-slate-950/30 backdrop-blur">
          {linkProcessing && (
            <div className="rounded-2xl border border-blue-200/60 bg-blue-500/15 px-3 py-2 text-[12px] text-blue-100">
              <span className="msr msr-thin mr-1 text-[16px]">hourglass_top</span>
              Vérification du lien…
            </div>
          )}

          {linkError && (
            <div className="rounded-2xl border border-rose-300/60 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-100">
              <span className="msr msr-thin mr-1 text-[16px]">error</span>
              {linkError}
            </div>
          )}

          {banner && (
            <div
              className={`rounded-2xl px-3 py-2 text-[12px] ${
                banner.tone === 'success'
                  ? 'border border-emerald-300/60 bg-emerald-500/10 text-emerald-50'
                  : banner.tone === 'info'
                    ? 'border border-blue-300/60 bg-blue-500/10 text-blue-100'
                    : 'border border-rose-300/60 bg-rose-500/10 text-rose-100'
              }`}
            >
              <span className="msr msr-thin mr-1 text-[16px]">
                {banner.tone === 'success' ? 'check_circle' : banner.tone === 'info' ? 'info' : 'error'}
              </span>
              {banner.message}
            </div>
          )}

          {mode === 'login' && (
            <form className="space-y-5" onSubmit={handleLogin}>
              <div>
                <label htmlFor="email" className="text-[12px] font-medium uppercase tracking-wide text-white/70">
                  E-mail
                </label>
                <div className="mt-1.5">
                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white shadow-inner focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-400/60"
                    placeholder="vous@sabaya.co"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="text-[12px] font-medium uppercase tracking-wide text-white/70">
                  Mot de passe
                </label>
                <div className="mt-1.5">
                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white shadow-inner focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-400/60"
                    placeholder="Mot de passe Supabase"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-500 px-4 py-3 text-[13px] font-semibold text-white shadow-xl shadow-blue-500/30 transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-70"
                disabled={submitting}
              >
                <span className="msr msr-thin text-[18px]">{submitting ? 'hourglass_top' : 'login'}</span>
                {submitting ? 'Connexion…' : 'Se connecter'}
              </button>

              <button
                type="button"
                onClick={() => resetFormState('forgot')}
                className="w-full text-center text-[11px] text-white/60 underline-offset-2 hover:underline"
              >
                Mot de passe oublié&nbsp;?
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form className="space-y-4" onSubmit={handleForgot}>
              <div>
                <label
                  htmlFor="forgot-email"
                  className="text-[12px] font-medium uppercase tracking-wide text-white/70"
                >
                  E-mail professionnel
                </label>
                <div className="mt-1.5">
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(event) => setForgotEmail(event.target.value)}
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white shadow-inner focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-400/60"
                    placeholder="vous@sabaya.co"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-500 px-4 py-3 text-[13px] font-semibold text-white shadow-xl shadow-blue-500/30 transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-70"
                disabled={submitting}
              >
                <span className="msr msr-thin text-[18px]">{submitting ? 'hourglass_top' : 'mail'}</span>
                {submitting ? 'Envoi en cours…' : 'Envoyer le lien de réinitialisation'}
              </button>

              <button
                type="button"
                onClick={() => resetFormState('login')}
                className="w-full text-center text-[11px] text-white/60 underline-offset-2 hover:underline"
              >
                Retour à la connexion
              </button>
            </form>
          )}

          {mode === 'set-password' && !linkProcessing && (
            <form className="space-y-4" onSubmit={handleSetPassword}>
              <div>
                <label className="text-[12px] font-medium uppercase tracking-wide text-white/70">E-mail</label>
                <div className="mt-1.5 flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white">
                  <span className="msr msr-thin text-[18px] text-blue-200">alternate_email</span>
                  <span className="truncate">{prefilledEmail || 'Utilisateur inconnu'}</span>
                </div>
              </div>

              <div>
                <label htmlFor="new-password" className="text-[12px] font-medium uppercase tracking-wide text-white/70">
                  Nouveau mot de passe
                </label>
                <div className="mt-1.5">
                  <input
                    id="new-password"
                    type="password"
                    required
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white shadow-inner focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-400/60"
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="text-[12px] font-medium uppercase tracking-wide text-white/70"
                >
                  Confirmation
                </label>
                <div className="mt-1.5">
                  <input
                    id="confirm-password"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-[13px] text-white shadow-inner focus:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-400/60"
                    placeholder="Répétez votre mot de passe"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-500 px-4 py-3 text-[13px] font-semibold text-white shadow-xl shadow-blue-500/30 transition hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-70"
                disabled={submitting}
              >
                <span className="msr msr-thin text-[18px]">{submitting ? 'hourglass_top' : 'lock_reset'}</span>
                {submitting ? 'Mise à jour…' : 'Enregistrer le mot de passe'}
              </button>

              <button
                type="button"
                onClick={() => resetFormState('login')}
                className="w-full text-center text-[11px] text-white/60 underline-offset-2 hover:underline"
              >
                Annuler
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
