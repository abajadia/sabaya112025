import { MacWindow } from '@/shared/components/window/MacWindow'
import { supabase } from '@/shared/supabase/client'
import {
  DEFAULT_WALLPAPER,
  addWallpaper,
  setAvatar,
  setGlass,
  setNotificationPreference,
  setWallpaper,
  useSettings,
} from '@/shared/state/settings'
import type { GlassLevel, NotificationKey } from '@/shared/state/settings'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/shared/auth/AuthProvider'
import { createPortal } from 'react-dom'
import { ConfirmDeleteDialog } from '@/shared/components/ConfirmDeleteDialog'
import type { FormEvent } from 'react'

type Props = { open: boolean; openSignal?: number; onClose: () => void }

type PermissionTone = 'emerald' | 'blue' | 'amber'
type PermissionKey =
  | 'posCharifa'
  | 'posOtherLocations'
  | 'copilot'
  | 'homeDashboard'
  | 'catalog'
  | 'purchases'
  | 'reports'
  | 'finance'
  | 'inventoryOperations'
  | 'inventoryCosts'
  | 'inventoryKpiCards'
type PermissionModule = { key: PermissionKey; label: string; description: string; icon: string; critical?: boolean }
type RoleId = 'admin' | 'globalManager' | 'beautyManager'
type RolePreset = {
  id: RoleId
  name: string
  description: string
  badge?: { label: string; tone: PermissionTone }
  permissions: Record<PermissionKey, boolean>
}

type TeamMemberStatus = 'invited' | 'active' | 'suspended'

type TeamMember = {
  id: string
  email: string
  full_name: string | null
  role_code: string
  status: TeamMemberStatus
  invited_at: string | null
  last_sign_in_at: string | null
}

type InviteResult = {
  invitationSent: boolean
  status: TeamMemberStatus
  message: string
  inviteError?: string | null
}

type NotificationBadgeTone = PermissionTone

type NotificationGroupItem = {
  key: NotificationKey
  label: string
  description: string
  meta?: string
  badgeTone?: NotificationBadgeTone
}

type NotificationGroupDefinition = {
  id: string
  label: string
  description: string
  icon: string
  accent: string
  items: NotificationGroupItem[]
}

const NOTIFICATION_GROUPS: NotificationGroupDefinition[] = [
  {
    id: 'digest',
    label: 'Synthèses & Copilot',
    description: 'Restez informé(e) des indicateurs clés et des suggestions générées automatiquement.',
    icon: 'insights',
    accent: 'bg-[#5f7ec4]/10 text-[#5f7ec4]',
    items: [
      {
        key: 'dailyDigest',
        label: 'Brief quotidien',
        description: 'Résumé des ventes, encaissements et variations critiques envoyé chaque matin.',
        meta: '07h00',
        badgeTone: 'blue',
      },
      {
        key: 'weeklyDigest',
        label: 'Rapport hebdo du lundi',
        description: 'Synthèse consolidée avec les tendances, objectifs et risques détectés.',
        meta: 'Lundi',
        badgeTone: 'blue',
      },
      {
        key: 'copilotSuggestions',
        label: 'Suggestions Copilot',
        description: 'Notification quand Copilot détecte une anomalie ou propose une action proactive.',
        meta: 'Temps réel',
        badgeTone: 'blue',
      },
    ],
  },
  {
    id: 'operations',
    label: 'Opérations & stocks',
    description: 'Suivez les alertes critiques côté inventaire et supply.',
    icon: 'inventory_2',
    accent: 'bg-[#5f7ec4]/10 text-[#5f7ec4]',
    items: [
      {
        key: 'lowStock',
        label: 'Alertes rupture',
        description: 'Préviens lorsque les seuils configurés sont atteints ou dépassés.',
        meta: 'Critique',
        badgeTone: 'blue',
      },
      {
        key: 'purchaseDeliveries',
        label: 'Réceptions fournisseurs',
        description: 'Envoi lors de la validation d’un bon d’entrée ou d’une livraison partielle.',
        meta: 'À la validation',
        badgeTone: 'blue',
      },
      {
        key: 'teamApprovals',
        label: 'Demandes d’approbation',
        description: 'Demandes en attente (remises, transferts, mouvements sensibles).',
        meta: 'Temps réel',
        badgeTone: 'blue',
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance & factures',
    description: 'Gardez un œil sur les encaissements et la trésorerie.',
    icon: 'account_balance',
    accent: 'bg-[#5f7ec4]/10 text-[#5f7ec4]',
    items: [
      {
        key: 'invoiceReminders',
        label: 'Factures impayées',
        description: 'Rappel automatique avant échéance + relance quotidienne en cas de retard.',
        meta: 'Quotidien',
        badgeTone: 'blue',
      },
      {
        key: 'cashAlerts',
        label: 'Seuils de trésorerie',
        description: 'Alerte quand la caisse ou les comptes descendent sous le seuil défini.',
        meta: 'Temps réel',
        badgeTone: 'blue',
      },
    ],
  },
]

const TEAM_MEMBER_STATUS_STYLE: Record<
  TeamMemberStatus,
  { label: string; badge: string; dot: string }
> = {
  invited: {
    label: 'Invitation en attente',
    badge: 'border border-amber-200 bg-amber-50 text-amber-700',
    dot: 'bg-amber-500',
  },
  active: {
    label: 'Actif',
    badge: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500',
  },
  suspended: {
    label: 'Suspendu',
    badge: 'border border-rose-200 bg-rose-50 text-rose-600',
    dot: 'bg-rose-500',
  },
}

const BADGE_TONE_CLASS: Record<PermissionTone, string> = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  blue: 'border-[#5f7ec4]/30 bg-[#5f7ec4]/10 text-[#5f7ec4]',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
}

const PERMISSION_MODULES: PermissionModule[] = [
  {
    key: 'posCharifa',
    label: 'Point de vente · Charifa Beauty',
    description: 'Accéder au dépôt Charifa Beauty et gérer ventes, transactions et caisse.',
    icon: 'storefront',
  },
  {
    key: 'posOtherLocations',
    label: 'Point de vente · autres dépôts',
    description: 'Basculer sur les dépôts Sabaya, Consignations, Shopify… depuis le POS.',
    icon: 'warehouse',
  },
  {
    key: 'copilot',
    label: 'Sabaya Copilot',
    description: 'Utiliser l’assistant conversationnel intégré et ses actions automatisées.',
    icon: 'smart_toy',
    critical: true,
  },
  {
    key: 'homeDashboard',
    label: 'Accueil (dashboard)',
    description: 'Consulter la synthèse d’activité, KPI financiers et raccourcis globaux.',
    icon: 'home_app_logo',
    critical: true,
  },
  {
    key: 'catalog',
    label: 'Catalogue',
    description: 'Créer/éditer les fiches produits, collections et prix détaillés.',
    icon: 'style',
  },
  {
    key: 'purchases',
    label: 'Achats & fournisseurs',
    description: 'Préparer les commandes fournisseurs, réceptionner et suivre les coûts associés.',
    icon: 'local_shipping',
  },
  {
    key: 'reports',
    label: 'Rapports & analytics',
    description: 'Accéder aux tableaux de bord avancés et exporter les reporting financiers.',
    icon: 'insights',
  },
  {
    key: 'finance',
    label: 'Finances',
    description: 'Gérer la trésorerie, les règlements et la comptabilité centralisée.',
    icon: 'account_balance',
    critical: true,
  },
  {
    key: 'inventoryOperations',
    label: 'Inventaires · opérations',
    description: 'Créer des mouvements, ajustements et suivre les niveaux de stock.',
    icon: 'inventory_2',
  },
  {
    key: 'inventoryCosts',
    label: 'Inventaires · valorisation',
    description: 'Afficher les coûts, marges et valorisations théoriques des stocks.',
    icon: 'account_balance_wallet',
  },
  {
    key: 'inventoryKpiCards',
    label: 'Inventaires · KPI financiers',
    description: 'Afficher les cartes KPI (coût, valeur, bénéfices et marge) dans la vue inventaire.',
    icon: 'query_stats',
  },
]

const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'admin',
    name: 'Admin',
    description: 'Accès absolu à toutes les fenêtres, données financières et modules sensibles.',
    badge: { label: 'Complet', tone: 'emerald' },
    permissions: {
      posCharifa: true,
      posOtherLocations: true,
      copilot: true,
      homeDashboard: true,
      catalog: true,
      purchases: true,
      reports: true,
      finance: true,
      inventoryOperations: true,
      inventoryCosts: true,
      inventoryKpiCards: true,
    },
  },
  {
    id: 'globalManager',
    name: 'Global Manager',
    description: 'Pilote les opérations sans exposer les informations financières sensibles.',
    badge: { label: 'Focus opérations', tone: 'blue' },
    permissions: {
      posCharifa: true,
      posOtherLocations: true,
      copilot: true,
      homeDashboard: false,
      catalog: false,
      purchases: true,
      reports: false,
      finance: false,
      inventoryOperations: true,
      inventoryCosts: false,
      inventoryKpiCards: false,
    },
  },
  {
    id: 'beautyManager',
    name: 'Beauty Center Manager',
    description: 'Gère uniquement la boutique Charifa Beauty depuis le POS, sans Copilot.',
    badge: { label: 'Charifa Beauty', tone: 'amber' },
    permissions: {
      posCharifa: true,
      posOtherLocations: false,
      copilot: false,
      homeDashboard: false,
      catalog: false,
      purchases: false,
      reports: false,
      finance: false,
      inventoryOperations: false,
      inventoryCosts: false,
      inventoryKpiCards: false,
    },
  },
]

const ROLE_PRESET_LOOKUP: Record<RoleId, RolePreset> = ROLE_PRESETS.reduce(
  (acc, role) => {
    acc[role.id] = role
    return acc
  },
  {} as Record<RoleId, RolePreset>
)

const ROLE_IDS: RoleId[] = ROLE_PRESETS.map((role) => role.id)

const PERMISSION_KEYS: PermissionKey[] = PERMISSION_MODULES.map((module) => module.key)

const DEFAULT_MATRIX: Record<RoleId, Record<PermissionKey, boolean>> = ROLE_IDS.reduce((acc, id) => {
  acc[id] = { ...ROLE_PRESET_LOOKUP[id].permissions }
  return acc
}, {} as Record<RoleId, Record<PermissionKey, boolean>>)

const ROLE_ID_TO_CODE: Record<RoleId, string> = {
  admin: 'admin',
  globalManager: 'global_manager',
  beautyManager: 'beauty_manager',
}

const ROLE_CODE_TO_ID: Record<string, RoleId> = {
  admin: 'admin',
  global_manager: 'globalManager',
  beauty_manager: 'beautyManager',
}

function cloneMatrix(matrix: Record<RoleId, Record<PermissionKey, boolean>>): Record<RoleId, Record<PermissionKey, boolean>> {
  return ROLE_IDS.reduce((acc, id) => {
    acc[id] = { ...matrix[id] }
    return acc
  }, {} as Record<RoleId, Record<PermissionKey, boolean>>)
}

function ensurePermissionShape(
  value: unknown,
  fallback: Record<PermissionKey, boolean>
): Record<PermissionKey, boolean> {
  const next: Record<PermissionKey, boolean> = { ...fallback }
  if (typeof value === 'object' && value !== null) {
    for (const key of PERMISSION_KEYS) {
      const candidate = (value as Record<string, unknown>)[key]
      if (typeof candidate === 'boolean') next[key] = candidate
    }
  }
  return next
}

function isPermissionTone(value: unknown): value is PermissionTone {
  return value === 'emerald' || value === 'blue' || value === 'amber'
}

export function SettingsWindow({ open, openSignal = 0, onClose }: Props) {
  const [minimized, setMinimized] = useState(false)
  const { glass } = useSettings() // call hooks before any conditional return
  const [tab, setTab] = useState<'appearance' | 'wallpapers' | 'user' | 'notifications' | 'documents' | 'admin'>('wallpapers')

  useEffect(() => { if (open) setMinimized(false) }, [open])
  useEffect(() => { if (open) setMinimized(false) }, [openSignal])
  if (!open || minimized) return null

  return (
    <MacWindow
      title="Paramètres"
      dockId="settings"
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
    >
      <div className="h-full grid grid-cols-[232px_1fr] gap-6 px-5 py-4 text-slate-800">
        {/* Sidebar */}
        <aside className="p-1 pr-3 flex h-full flex-col">
          <div className="flex items-center gap-3 pb-3">
            <div className="grid place-items-center w-9 h-9 rounded-xl bg-[#5f7ec4] text-white shadow">
              <span className="msr msr-thin">tune</span>
            </div>
            <div className="text-[15px] font-semibold">Paramètres</div>
          </div>
          <nav className="mt-1 grid gap-2">
            {([
              { id: 'appearance', label: 'Apparence', icon: 'palette' },
              { id: 'wallpapers', label: "Fond d'écran", icon: 'image' },
              { id: 'user', label: 'Utilisateur', icon: 'account_circle' },
              { id: 'notifications', label: 'Notifications', icon: 'notifications' },
              { id: 'documents', label: 'Documents', icon: 'description' },
              { id: 'admin', label: 'Admin', icon: 'admin_panel_settings' },
            ] as const).map((it) => (
              <button
                key={it.id}
                onClick={() => setTab(it.id)}
                className={`flex items-center gap-3 px-3 h-9 rounded-xl text-[13px] transition-colors ${
                  tab === it.id
                    ? 'bg-[#5f7ec4]/10 text-[#5f7ec4] ring-1 ring-[#5f7ec4]/25 shadow-sm'
                    : 'hover:bg-black/5 text-slate-800'
                }`}
                aria-current={tab === it.id}
              >
                <span className="msr msr-thin text-[18px]">{it.icon}</span>
                <span>{it.label}</span>
              </button>
            ))}
          </nav>
          <div className="mt-auto pt-4">
            <button
              type="button"
              onClick={async () => {
                await supabase.auth.signOut()
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-3 py-2 text-[12px] font-medium text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-white"
            >
              <span className="msr msr-thin text-[16px]">logout</span>
              Se déconnecter
            </button>
          </div>
        </aside>

        {/* Content area */}
        <section className="p-1 overflow-y-auto">
          {tab === 'appearance' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Apparence générale</h3>
              </div>
              <div className="">
                <div className="text-[13px] font-medium mb-2 text-slate-900/90">Transparence des fenêtres</div>
                <TransparencySelector value={glass} onChange={(v) => setGlass(v)} />
              </div>
            </div>
          )}

          {tab === 'wallpapers' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Fond d'écran</h3>
                <AddWallpapersButton />
              </div>
              <WallpaperPicker />
            </div>
          )}

          {tab === 'user' && <UserProfileSection />}

          {tab === 'notifications' && <NotificationsSection />}

          {tab === 'documents' && (
            <PlaceholderSection title="Documents" desc="Chemins et options d'export. (À venir)" />
          )}

          {tab === 'admin' && <AdminPermissionsSection />}
        </section>
      </div>
    </MacWindow>
  )
}

function UserProfileSection() {
  const { avatarUrl } = useSettings()
  const { user, signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [passwordFeedback, setPasswordFeedback] = useState<
    { type: 'success' | 'error'; message: string } | null
  >(null)

  async function handleFile(file: File) {
    const data = await file.arrayBuffer()
    const blob = new Blob([data])
    const url = URL.createObjectURL(blob)
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.src = url
    })
    const size = 320
    const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * scale)
    const h = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
    const offsetX = (size - w) / 2
    const offsetY = (size - h) / 2
    ctx.drawImage(img, offsetX, offsetY, w, h)
    const out = canvas.toDataURL('image/jpeg', 0.92)
    URL.revokeObjectURL(url)
    setAvatar(out)
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordFeedback(null)
    if (newPassword.length < 8) {
      setPasswordFeedback({ type: 'error', message: 'Le mot de passe doit contenir au moins 8 caractères.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', message: 'Les mots de passe ne correspondent pas.' })
      return
    }

    setUpdatingPassword(true)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setUpdatingPassword(false)

    if (error) {
      console.error('[Settings] Failed to update password', error)
      setPasswordFeedback({
        type: 'error',
        message: "Impossible de mettre à jour le mot de passe. Réessayez ou contactez l'administrateur.",
      })
      return
    }

    setNewPassword('')
    setConfirmPassword('')
    setPasswordFeedback({
      type: 'success',
      message: 'Mot de passe mis à jour avec succès.',
    })
  }

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
    } catch (error) {
      console.error('[Settings] Failed to sign out', error)
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-[28px] border border-white/60 bg-gradient-to-br from-white/90 to-slate-50/80 p-6 shadow-[0_12px_40px_rgba(15,23,42,0.08)] backdrop-blur-lg">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4 md:gap-6">
            <div className="relative h-24 w-24 overflow-hidden rounded-3xl border border-white/70 bg-slate-100 shadow-inner">
              {avatarUrl ? (
                <img src={avatarUrl} className="h-full w-full object-cover" alt="Avatar utilisateur" />
              ) : (
                <div className="grid h-full w-full place-items-center text-slate-400 text-[28px]">🙂</div>
              )}
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400">Compte</p>
              <h3 className="text-[16px] font-semibold text-slate-900">Profil utilisateur</h3>
              {user?.email && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-white/80 px-3.5 py-1.5 text-[11px] text-slate-600 shadow-inner">
                  <span className="msr msr-thin text-[13px] text-slate-400">mail</span>
                  {user.email}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 md:items-end md:text-right w-[150px] sm:w-[165px]">
            <button
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-[32px] w-full items-center justify-center gap-1.5 rounded-full bg-slate-900 px-4 text-[10px] font-medium text-white shadow-[0_8px_20px_rgba(15,23,42,0.25)] transition hover:brightness-110"
            >
              <span className="msr msr-thin text-[13px]">upload</span>
              Importer
            </button>
            {avatarUrl && (
              <button
                onClick={() => setAvatar(null)}
                className="inline-flex h-[32px] w-full items-center justify-center rounded-full border border-white/60 bg-white/80 px-4 text-[10px] font-medium text-slate-500 shadow-inner transition hover:bg-white"
              >
                Réinitialiser
              </button>
            )}
            <button
              onClick={handleSignOut}
              disabled={signingOut}
              className="inline-flex h-[32px] w-full items-center justify-center gap-1.5 rounded-full border border-white/70 bg-white text-[10px] font-medium text-slate-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_6px_20px_rgba(15,23,42,0.08)] transition hover:border-slate-200 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <span className="msr msr-thin text-[13px]">{signingOut ? 'hourglass_top' : 'logout'}</span>
              {signingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/jpg"
        className="sr-only"
        onChange={async (event) => {
          const file = event.target.files?.[0]
          if (file) {
            await handleFile(file)
          }
          if (inputRef.current) inputRef.current.value = ''
        }}
      />

      <form
        onSubmit={handlePasswordSubmit}
        className="rounded-3xl border border-slate-200/70 bg-white/80 p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-[13px] font-semibold text-slate-900">Changer le mot de passe</h4>
          </div>
          {passwordFeedback && (
            <div
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] ${
                passwordFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-600'
              }`}
            >
              <span className="msr msr-thin text-[16px]">
                {passwordFeedback.type === 'success' ? 'check_circle' : 'error'}
              </span>
              {passwordFeedback.message}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="flex w-full flex-col gap-1 text-[12px] text-slate-600">
            Nouveau mot de passe
            <input
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value)
                if (passwordFeedback) setPasswordFeedback(null)
              }}
              type="password"
              autoComplete="new-password"
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 shadow-sm focus:border-slate-400 focus:outline-none"
              placeholder="Au moins 8 caractères"
            />
          </label>
          <label className="flex w-full flex-col gap-1 text-[12px] text-slate-600">
            Confirmer le mot de passe
            <input
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value)
                if (passwordFeedback) setPasswordFeedback(null)
              }}
              type="password"
              autoComplete="new-password"
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 shadow-sm focus:border-slate-400 focus:outline-none"
              placeholder="Répétez le mot de passe"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updatingPassword}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-slate-900 px-4 text-[12px] font-medium text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
          >
            <span className="msr msr-thin text-[16px]">{updatingPassword ? 'hourglass_top' : 'lock_reset'}</span>
            {updatingPassword ? 'Mise à jour…' : 'Mettre à jour'}
          </button>
        </div>
      </form>
    </div>
  )
}

function NotificationsSection() {
  const { notifications } = useSettings()
  const { user } = useAuth()

  const togglePreference = useCallback(
    (key: NotificationKey) => {
      setNotificationPreference(key, !notifications[key])
    },
    [notifications],
  )

  const emailTarget = user?.email ?? 'Adresse email Sabaya'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4 rounded-3xl bg-white/90 px-5 py-4 shadow-sm">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#5f7ec4] text-white shadow-[0_10px_24px_rgba(95,126,196,0.28)]">
          <span className="msr msr-thin text-[22px]">forward_to_inbox</span>
        </div>
        <div className="min-w-[220px] flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5f7ec4]">Destinataire principal</p>
          <p className="text-[14px] font-medium text-slate-900">{emailTarget}</p>
        </div>
      </div>

      {NOTIFICATION_GROUPS.map((group) => (
        <div
          key={group.id}
          className="rounded-3xl border border-slate-200/80 bg-white/75 px-5 py-4 shadow-sm backdrop-blur"
        >
          <div className="flex items-center gap-3">
            <div className={`grid h-10 w-10 place-items-center rounded-2xl ${group.accent}`}>
              <span className="msr msr-thin text-[18px]">{group.icon}</span>
            </div>
            <div>
              <p className="text-[13px] font-semibold text-slate-900">{group.label}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-2">
            {group.items.map((item) => (
              <NotificationPreferenceRow
                key={item.key}
                item={item}
                enabled={Boolean(notifications[item.key])}
                onToggle={() => togglePreference(item.key)}
              />
            ))}
          </div>
        </div>
      ))}

      <p className="text-center text-[11px] text-slate-500">
        Les préférences sont enregistrées localement et seront synchronisées automatiquement dès que Sabaya Cloud sera
        disponible.
      </p>
    </div>
  )
}

function NotificationPreferenceRow({
  item,
  enabled,
  onToggle,
}: {
  item: NotificationGroupItem
  enabled: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full items-center gap-4 rounded-2xl border px-4 py-3 text-left text-slate-900 shadow-[0_4px_18px_rgba(15,23,42,0.05)] transition-colors ${
        enabled ? 'border-[#5f7ec4]/30 bg-[#5f7ec4]/8' : 'border-slate-200/80 bg-white/70 hover:border-slate-300'
      }`}
      aria-pressed={enabled}
    >
      <div className="flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
          {item.label}
          {item.meta && <NotificationMetaBadge tone={item.badgeTone}>{item.meta}</NotificationMetaBadge>}
        </div>
        <p className="mt-0.5 text-[12px] text-slate-500">{item.description}</p>
      </div>
      <NotificationSwitch checked={enabled} />
    </button>
  )
}

function NotificationMetaBadge({ children, tone = 'blue' }: { children: string; tone?: NotificationBadgeTone }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${BADGE_TONE_CLASS[tone]}`}
    >
      {children}
    </span>
  )
}

function NotificationSwitch({ checked }: { checked: boolean }) {
  return (
    <span
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
        checked ? 'bg-[#5f7ec4]' : 'bg-slate-300/80'
      }`}
      aria-hidden="true"
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[4px]'
        }`}
      />
    </span>
  )
}

function TransparencySelector({ value, onChange }: { value: GlassLevel; onChange: (v: GlassLevel) => void }) {
  const opts: { key: GlassLevel; label: string }[] = [
    { key: 'veryLow', label: 'Très faible' },
    { key: 'low', label: 'Faible' },
    { key: 'medium', label: 'Moyenne' },
    { key: 'high', label: 'Élevée' },
    { key: 'veryHigh', label: 'Très élevée' },
  ]
  return (
    <div className="inline-flex items-center rounded-full bg-white/70 ring-1 ring-slate-300/60 shadow-inner overflow-hidden">
      {opts.map((o, i) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          aria-pressed={value === o.key}
          className={`px-4 h-9 text-[12px] transition-colors ${
            value === o.key
              ? 'bg-slate-900 text-white'
              : 'text-slate-800 hover:bg-slate-100/70'
          } ${i !== 0 ? 'border-l border-slate-200/80' : ''}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function AddWallpapersButton() {
  const id = useId()
  const inputRef = useRef<HTMLInputElement | null>(null)
  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/*"
        className="sr-only"
        multiple
        onChange={async (e) => {
          const files = Array.from(e.target.files || [])
          for (const file of files) {
            try {
              const data = await file.arrayBuffer()
              const originalBlob = new Blob([data])
              const originalUrl = URL.createObjectURL(originalBlob)
              const image = await new Promise<HTMLImageElement>((resolve, reject) => {
                const img = new Image()
                img.onload = () => resolve(img)
                img.onerror = reject
                img.src = originalUrl
              })

              const maxSide = 1600
              const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
              const width = Math.max(1, Math.round(image.naturalWidth * scale))
              const height = Math.max(1, Math.round(image.naturalHeight * scale))
              const canvas = document.createElement('canvas')
              canvas.width = width
              canvas.height = height
              const ctx = canvas.getContext('2d')!
              ctx.drawImage(image, 0, 0, width, height)

              URL.revokeObjectURL(originalUrl)

              const processedBlob = await new Promise<Blob>((resolve, reject) => {
                canvas.toBlob((blob) => {
                  if (blob) resolve(blob)
                  else reject(new Error('Impossible de compresser le fond d\'écran'))
                }, 'image/jpeg', 0.82)
              })

              let publicUrl: string | null = null
              try {
                const name = typeof crypto !== 'undefined' && 'randomUUID' in crypto
                  ? crypto.randomUUID()
                  : `${Date.now()}-${Math.random().toString(36).slice(2)}`
                const path = `uploads/${name}.jpg`
                const { error: uploadError } = await supabase.storage.from('wallpapers').upload(path, processedBlob, {
                  cacheControl: '3600',
                  contentType: 'image/jpeg',
                  upsert: false,
                })
                if (uploadError) throw uploadError
                const { data: publicData } = supabase.storage.from('wallpapers').getPublicUrl(path)
                publicUrl = publicData?.publicUrl ?? null
              } catch (storageError) {
                console.error('[Settings] Failed to upload wallpaper to Supabase Storage', storageError)
              }

              const previewUrl = publicUrl ?? URL.createObjectURL(processedBlob)
              await addWallpaper(previewUrl, { skipRemote: !publicUrl })

              if (!publicUrl) {
                setTimeout(() => URL.revokeObjectURL(previewUrl), 10_000)
              }
            } catch (error) {
              console.error('[Settings] Failed to process wallpaper', error)
            }
          }
          if (inputRef.current) inputRef.current.value = ''
        }}
      />
      <button
        onClick={() => inputRef.current?.click()}
        title="Ajouter des fonds d'écran"
        aria-label="Ajouter des fonds d'écran"
        className="inline-flex items-center justify-center h-8 w-8 rounded-full bg-white/70 backdrop-blur-sm ring-1 ring-slate-200/60 text-slate-800 hover:bg-white/85 hover:ring-slate-300 shadow-sm active:scale-[0.98] transition-all"
      >
        <span className="msr msr-thin text-[16px]">add</span>
      </button>
    </>
  )
}

function WallpaperPicker() {
  const { wallpaper, customWallpapers } = useSettings()

  async function compress(file: File): Promise<string> {
    const data = await file.arrayBuffer()
    const blob = new Blob([data])
    const url = URL.createObjectURL(blob)
    const img = await new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = url })
    const maxSide = 2200
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * scale)
    const h = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    const out = canvas.toDataURL('image/jpeg', 0.9)
    URL.revokeObjectURL(url)
    return out
  }

  const remoteWallpapers = Array.isArray(customWallpapers) ? customWallpapers : []
  const shouldIncludeDefault = remoteWallpapers.length === 0 || wallpaper === DEFAULT_WALLPAPER
  const wallpapers = shouldIncludeDefault
    ? [DEFAULT_WALLPAPER, ...remoteWallpapers.filter((src) => src !== DEFAULT_WALLPAPER)]
    : remoteWallpapers

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        {wallpapers.map((src) => (
          <button
            key={src}
            onClick={() => setWallpaper(src)}
            className={`relative rounded-xl overflow-hidden ring-1 ${
              wallpaper === src ? 'ring-[#5f7ec4]' : 'ring-black/10'
            } bg-white/32 shadow-sm group hover:shadow-md transition-shadow`}
          >
            <img src={src} alt="fond" className="w-full h-24 object-cover group-hover:scale-[1.01] transition-transform" />
            {wallpaper === src && (
              <span className="absolute top-1.5 right-1.5 bg-[#5f7ec4] text-white text-[10px] px-1.5 py-0.5 rounded-full shadow">Actif</span>
            )}
          </button>
        ))}
        {/* Upload tile removed: Add button in header covers the use case */}
      </div>
    </div>
  )
}

// UploadTile removed (redundant) — AddWallpapersButton handles uploads

function PlaceholderSection({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-2xl bg-white/65 backdrop-blur-md ring-1 ring-black/10 shadow-sm p-6 grid place-items-center min-h-[280px] text-center">
      <div>
        <div className="text-[14px] font-semibold mb-1">{title}</div>
        <p className="text-[12px] text-slate-600">{desc}</p>
      </div>
    </div>
  )
}

function AdminPermissionsSection() {
  const isBrowser = typeof window !== 'undefined'
  const { user } = useAuth()
  const [selectedRole, setSelectedRole] = useState<RoleId>(ROLE_PRESETS[0].id)
  const [roleLookup, setRoleLookup] = useState<Record<RoleId, RolePreset>>(ROLE_PRESET_LOOKUP)
  const [baselineMatrix, setBaselineMatrix] = useState<Record<RoleId, Record<PermissionKey, boolean>>>(() => cloneMatrix(DEFAULT_MATRIX))
  const [matrix, setMatrix] = useState<Record<RoleId, Record<PermissionKey, boolean>>>(() => cloneMatrix(DEFAULT_MATRIX))
  const [loading, setLoading] = useState<boolean>(isBrowser)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([])
  const [teamLoading, setTeamLoading] = useState<boolean>(isBrowser)
  const [teamError, setTeamError] = useState<string | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteBanner, setInviteBanner] = useState<{ tone: 'success' | 'info' | 'error'; message: string } | null>(null)
  const [cancelTarget, setCancelTarget] = useState<TeamMember | null>(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TeamMember | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)

  const fetchTeamMembers = useCallback(async () => {
    if (!isBrowser) return
    setTeamLoading(true)
    setTeamError(null)
    try {
      const { data, error } = await supabase
        .from('team_members')
        .select('id,email,full_name,role_code,status,invited_at,last_sign_in_at')
        .order('invited_at', { ascending: false })
      if (error) throw error
      setTeamMembers((data ?? []) as TeamMember[])
    } catch (error) {
      console.error('[Settings] Failed to load team members from Supabase', error)
      setTeamError("Impossible de récupérer les utilisateurs depuis Supabase.")
    } finally {
      setTeamLoading(false)
    }
  }, [isBrowser])

  useEffect(() => {
    void fetchTeamMembers()
  }, [fetchTeamMembers])

  useEffect(() => {
    if (!inviteBanner || typeof window === 'undefined') return
    const timeout = window.setTimeout(() => setInviteBanner(null), 8000)
    return () => window.clearTimeout(timeout)
  }, [inviteBanner])

  const handleInviteSuccess = useCallback(
    (result: InviteResult) => {
      setInviteBanner({
        tone: result.invitationSent ? 'success' : 'info',
        message: result.inviteError ? `${result.message} (${result.inviteError})` : result.message,
      })
      void fetchTeamMembers()
    },
    [fetchTeamMembers],
  )

  const handleInviteError = useCallback((message: string) => {
    setInviteBanner({ tone: 'error', message })
  }, [])

  const handleCancelInvitation = useCallback(async () => {
    if (!cancelTarget) return
    setCancelLoading(true)
    try {
      const { data, error } = await supabase.functions.invoke<{
        success?: boolean
        message?: string
        error?: string
        warning?: string | null
      }>('team-revoke', {
        body: { teamMemberId: cancelTarget.id },
      })

      if (error || !data?.success) {
        const message = error?.message ?? data?.error ?? data?.message ?? "Suppression de l'invitation impossible."
        setInviteBanner({ tone: 'error', message })
      } else {
        const tone = data.warning ? 'info' : 'success'
        setInviteBanner({ tone, message: data.message ?? `Invitation annulée pour ${cancelTarget.email}.` })
        await fetchTeamMembers()
      }
    } catch (err) {
      console.error('[Settings] Failed to revoke invitation', err)
      setInviteBanner({ tone: 'error', message: "Erreur inattendue lors de la suppression de l'invitation." })
    } finally {
      setCancelLoading(false)
      setCancelTarget(null)
    }
  }, [cancelTarget, fetchTeamMembers])

  const handleDeleteMember = useCallback(async () => {
    if (!deleteTarget) return
    setDeleteLoading(true)
    try {
      const email = deleteTarget.email
      const { data, error } = await supabase.functions.invoke<{
        success?: boolean
        message?: string
        error?: string
        warning?: string | null
      }>('team-delete', {
        body: { teamMemberId: deleteTarget.id },
      })

      if (error || !data?.success) {
        const message = error?.message ?? data?.error ?? data?.message ?? 'Suppression impossible. Vérifiez Supabase.'
        if (email) {
          const { data: rpcData, error: rpcError } = await supabase.rpc('delete_team_member', {
            p_email: email,
          })

          if (rpcError) {
            console.error('[Settings] Failed to delete team member via RPC', rpcError)
            setInviteBanner({ tone: 'error', message })
          } else {
            const first = (Array.isArray(rpcData) ? rpcData[0] : null) as
              | { notes?: string | null; auth_deleted?: boolean | null }
              | null
            const rpcMessage =
              (first?.notes as string | undefined) ??
              `Le compte ${email} a été supprimé via Supabase.`
            const tone = first?.auth_deleted ? 'success' : 'info'
            setInviteBanner({ tone, message: rpcMessage })
            await fetchTeamMembers()
          }
        } else {
          setInviteBanner({ tone: 'error', message })
        }
      } else {
        const tone = data.warning ? 'info' : 'success'
        setInviteBanner({
          tone,
          message: data.message ?? `Le compte ${deleteTarget.email} a été supprimé.`,
        })
        await fetchTeamMembers()
      }
    } catch (err) {
      console.error('[Settings] Failed to delete team member', err)
      setInviteBanner({ tone: 'error', message: 'Erreur inattendue lors de la suppression du compte.' })
    } finally {
      setDeleteLoading(false)
      setDeleteTarget(null)
    }
  }, [deleteTarget, fetchTeamMembers])

  useEffect(() => {
    if (!isBrowser) return
    let cancelled = false
    setLoading(true)
    setLoadError(null)

    ;(async () => {
      try {
        const { data, error } = await supabase
          .from('admin_roles')
          .select('code,name,description,badge_label,badge_tone,permissions')
          .order('code', { ascending: true })

        if (error) throw error
        if (!data || data.length === 0) {
          if (!cancelled) setLoadError(null)
          return
        }

        const nextLookup: Record<RoleId, RolePreset> = { ...ROLE_PRESET_LOOKUP }
        const nextBaseline = cloneMatrix(DEFAULT_MATRIX)

        for (const row of data) {
          const roleId = ROLE_CODE_TO_ID[row.code ?? '']
          if (!roleId) continue

          const base = ROLE_PRESET_LOOKUP[roleId]
          const mergedPermissions = ensurePermissionShape(row.permissions, base.permissions)

          let badge = base.badge
          if (row.badge_label) {
            const tone = isPermissionTone(row.badge_tone) ? row.badge_tone : badge?.tone ?? 'emerald'
            badge = { label: row.badge_label, tone }
          }

          nextLookup[roleId] = {
            ...base,
            name: row.name ?? base.name,
            description: row.description ?? base.description,
            badge,
            permissions: mergedPermissions,
          }
          nextBaseline[roleId] = { ...mergedPermissions }
        }

        if (!cancelled) {
          setRoleLookup(nextLookup)
          setBaselineMatrix(nextBaseline)
          setMatrix(cloneMatrix(nextBaseline))
          setLoadError(null)
        }
      } catch (error) {
        console.error('[Settings] Failed to load admin roles from Supabase', error)
        if (!cancelled) {
          setLoadError('Impossible de récupérer les rôles depuis Supabase. Les valeurs locales sont utilisées.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isBrowser])

  const role = roleLookup[selectedRole] ?? ROLE_PRESET_LOOKUP[selectedRole]
  const permissions = matrix[selectedRole] ?? { ...DEFAULT_MATRIX[selectedRole] }
  const baseline = baselineMatrix[selectedRole] ?? { ...DEFAULT_MATRIX[selectedRole] }

  const dirty = useMemo(
    () => PERMISSION_KEYS.some((key) => permissions[key] !== baseline[key]),
    [permissions, baseline]
  )

  useEffect(() => {
    if (saveMessage?.type === 'success' && dirty) {
      setSaveMessage(null)
    }
  }, [dirty, saveMessage])

  const activeCount = useMemo(
    () => PERMISSION_MODULES.reduce((count, module) => (permissions[module.key] ? count + 1 : count), 0),
    [permissions]
  )

  const restrictedCount = PERMISSION_MODULES.length - activeCount
  const disableInteractions = loading || saving

  function togglePermission(key: PermissionKey) {
    const roleBaseline = baselineMatrix[selectedRole] ?? DEFAULT_MATRIX[selectedRole]
    setMatrix((current) => {
      const currentRole = current[selectedRole] ?? { ...roleBaseline }
      const nextRole = { ...currentRole, [key]: !currentRole[key] }
      return { ...current, [selectedRole]: nextRole }
    })
    setSaveMessage((message) => (message?.type === 'success' ? null : message))
  }

  function resetRole() {
    setMatrix((current) => ({
      ...current,
      [selectedRole]: { ...baseline },
    }))
    setSaveMessage(null)
  }

  async function handleSave() {
    const currentPermissions = matrix[selectedRole] ?? { ...baseline }
    const meta = roleLookup[selectedRole] ?? ROLE_PRESET_LOOKUP[selectedRole]
    const badge = meta.badge

    setSaving(true)
    setSaveMessage(null)
    try {
      const payload = {
        code: ROLE_ID_TO_CODE[selectedRole],
        name: meta.name,
        description: meta.description,
        badge_label: badge?.label ?? null,
        badge_tone: badge?.tone ?? null,
        permissions: currentPermissions,
      }

      const { error } = await supabase.from('admin_roles').upsert([payload], { onConflict: 'code' })
      if (error) throw error

      setBaselineMatrix((current) => ({
        ...current,
        [selectedRole]: { ...currentPermissions },
      }))
      setRoleLookup((current) => ({
        ...current,
        [selectedRole]: {
          ...(current[selectedRole] ?? meta),
          permissions: { ...currentPermissions },
        },
      }))

      setSaveMessage({ type: 'success', message: 'Permissions enregistrées avec succès.' })
    } catch (error) {
      console.error('[Settings] Failed to save admin permissions to Supabase', error)
      setSaveMessage({ type: 'error', message: 'Enregistrement impossible. Vérifiez Supabase ou réessayez.' })
    } finally {
      setSaving(false)
    }
  }

  const currentUserEmail = user?.email?.trim().toLowerCase() ?? null
  const pendingMemberId =
    cancelLoading && cancelTarget
      ? cancelTarget.id
      : deleteLoading && deleteTarget
        ? deleteTarget.id
        : null

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white/70 p-5 ring-1 ring-black/10 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
              <span className="msr msr-thin text-[18px] text-[#5f7ec4]">groups</span>
              Utilisateurs & accès
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {teamMembers.length} comptes enregistrés. Invitez de nouveaux membres pour accéder au bureau Sabaya.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchTeamMembers()}
              disabled={teamLoading}
              title="Rafraîchir la liste"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-slate-300 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="msr msr-thin text-[18px]">{teamLoading ? 'hourglass_top' : 'refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInviteOpen(true)
                setInviteBanner(null)
              }}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[#5f7ec4] px-4 text-[12px] font-semibold text-white shadow-sm transition hover:bg-[#4b6cba]"
            >
              <span className="msr msr-thin text-[18px]">person_add</span>
              Ajouter un utilisateur
            </button>
          </div>
        </div>

        {inviteBanner && (
          <div
            className={`mt-4 flex items-center gap-2 rounded-2xl border px-3 py-2 text-[11px] ${
              inviteBanner.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : inviteBanner.tone === 'info'
                  ? 'border-[#5f7ec4]/30 bg-[#5f7ec4]/8 text-[#5f7ec4]'
                  : 'border-rose-200 bg-rose-50 text-rose-600'
            }`}
          >
            <span className="msr msr-thin text-[16px]">
              {inviteBanner.tone === 'success' ? 'check_circle' : inviteBanner.tone === 'info' ? 'info' : 'error'}
            </span>
            <span>{inviteBanner.message}</span>
          </div>
        )}

        {teamError && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
            <span className="msr msr-thin text-[16px]">warning</span>
            <span>{teamError}</span>
          </div>
        )}

        <div className="mt-5 grid gap-3">
          {teamLoading && teamMembers.length === 0 ? (
            <div className="animate-pulse rounded-2xl border border-slate-200 bg-white/90 px-4 py-5 text-[12px] text-slate-400">
              Chargement de l'équipe…
            </div>
          ) : teamMembers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white/80 px-4 py-6 text-center text-[12px] text-slate-500">
              Aucun utilisateur n'est encore enregistré. Invitez votre première personne avec le bouton ci-dessus.
            </div>
          ) : (
            teamMembers.map((member) => (
              <TeamMemberRow
                key={member.id}
                member={member}
                roleLookup={roleLookup}
                onCancelInvite={(target) => {
                  setInviteBanner(null)
                  setCancelTarget(target)
                }}
                onDelete={(target) => {
                  setInviteBanner(null)
                  setDeleteTarget(target)
                }}
                disableActions={pendingMemberId === member.id}
                isCurrentUser={
                  currentUserEmail ? member.email.trim().toLowerCase() === currentUserEmail : false
                }
              />
            ))
          )}
        </div>
      </div>

      <InviteUserDialog
        open={inviteOpen}
        defaultRole={selectedRole}
        onClose={() => setInviteOpen(false)}
        onSuccess={(result) => {
          setInviteOpen(false)
          handleInviteSuccess(result)
        }}
        onError={(message) => {
          handleInviteError(message)
        }}
      />

      <ConfirmDeleteDialog
        open={Boolean(cancelTarget)}
        title="Retirer l'invitation ?"
        message={`L'invitation envoyée à ${cancelTarget?.email ?? 'cet utilisateur'} sera annulée. Il faudra renvoyer un nouveau lien pour lui redonner l'accès.`}
        badgeLabel={cancelTarget ? 'Invitations équipe' : undefined}
        cancelLabel="Annuler"
        confirmLabel="Supprimer"
        tone="info"
        loading={cancelLoading}
        onCancel={() => {
          if (cancelLoading) return
          setCancelTarget(null)
        }}
        onConfirm={() => {
          if (!cancelLoading) void handleCancelInvitation()
        }}
      />

      <ConfirmDeleteDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cet utilisateur ?"
        message={`Le compte ${deleteTarget?.email ?? 'sélectionné'} sera supprimé de Sabaya et retiré de Supabase Auth. Cette action est irréversible.`}
        cancelLabel="Annuler"
        confirmLabel="Supprimer"
        loading={deleteLoading}
        onCancel={() => {
          if (deleteLoading) return
          setDeleteTarget(null)
        }}
        onConfirm={() => {
          if (!deleteLoading) void handleDeleteMember()
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
          {ROLE_PRESETS.map((item) => {
            const remoteMeta = roleLookup[item.id] ?? item
            const selected = item.id === selectedRole
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedRole(item.id)}
                aria-pressed={selected}
                className={`h-9 rounded-2xl px-4 text-[12px] font-medium transition-colors ${
                  selected ? 'bg-white text-slate-900 shadow' : 'text-slate-600 hover:bg-black/10'
                }`}
              >
                {remoteMeta.name}
              </button>
            )
          })}
        </div>
        {(loading || loadError) && (
          <div
            className={`rounded-full px-3 py-1 text-[11px] shadow-sm ${
              loading
                ? 'border border-[#5f7ec4]/30 bg-[#5f7ec4]/8 text-[#5f7ec4]'
                : 'border border-amber-200 bg-amber-50 text-amber-700'
            }`}
          >
            {loading ? 'Synchronisation avec Supabase…' : loadError}
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl bg-white/70 p-5 ring-1 ring-black/10 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-[13px] font-semibold text-slate-900">{role.name}</div>
                {role.badge && (
                  <span className={`inline-flex h-5 items-center rounded-full border px-2 text-[10px] font-medium ${BADGE_TONE_CLASS[role.badge.tone]}`}>
                    {role.badge.label}
                  </span>
                )}
                {dirty && <span className="inline-flex h-5 items-center rounded-full bg-amber-100 px-2 text-[10px] font-medium text-amber-700">Modifié</span>}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{role.description}</p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetRole}
                  disabled={disableInteractions || !dirty}
                  className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[11px] font-medium transition ${
                    disableInteractions || !dirty
                      ? 'cursor-not-allowed border-amber-100 bg-amber-50 text-amber-300'
                      : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  }`}
                >
                  <span className="msr msr-thin text-[15px]">history</span>
                  Réinitialiser
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={disableInteractions || !dirty}
                  aria-busy={saving}
                  className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-[12px] font-semibold shadow-sm transition ${
                    disableInteractions || !dirty
                      ? 'bg-slate-400 text-white opacity-70 cursor-not-allowed'
                      : 'bg-slate-900 text-white hover:brightness-110'
                  }`}
                >
                  <span className="msr msr-thin text-[16px]">{saving ? 'hourglass_top' : 'save'}</span>
                  {saving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
              {saveMessage && (
                <div
                  className={`flex items-center gap-1 text-[11px] ${
                    saveMessage.type === 'success' ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  <span className="msr msr-thin text-[16px]">
                    {saveMessage.type === 'success' ? 'check_circle' : 'error'}
                  </span>
                  {saveMessage.message}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <span className="inline-flex h-7 items-center rounded-full bg-[#5f7ec4]/8 px-3 text-[11px] font-medium text-[#5f7ec4]">
              {activeCount} modules actifs
            </span>
            <span className="inline-flex h-7 items-center rounded-full bg-slate-100 px-3 text-[11px] text-slate-600">
              {restrictedCount} modules restreints
            </span>
          </div>

          <div className="mt-5 grid gap-3">
            {PERMISSION_MODULES.map((module) => {
              const enabled = permissions[module.key]
              return (
                <div
                  key={module.key}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-1 items-start gap-3">
                    <div className="mt-0.5 grid h-9 w-9 place-items-center rounded-xl bg-slate-900 text-white shadow">
                      <span className="msr msr-thin text-[18px]">{module.icon}</span>
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-[12px] font-semibold text-slate-900">{module.label}</div>
                        {module.critical && (
                          <span className="inline-flex h-5 items-center rounded-full bg-rose-50 px-2 text-[10px] font-medium text-rose-600">
                            Critique
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{module.description}</p>
                    </div>
                  </div>
                  <PermissionToggle
                    enabled={enabled}
                    onChange={() => togglePermission(module.key)}
                    label={`${module.label} pour ${role.name}`}
                    disabled={disableInteractions}
                  />
                </div>
              )
            })}
          </div>

          <p className="mt-4 text-[10px] text-slate-400">
            Les changements sont remontés dans Supabase dès l’enregistrement. Utilisez ces réglages comme référence avant une mise en production.
          </p>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4 text-white shadow">
          <div className="flex items-center gap-2 text-[12px] font-semibold">
            <span className="msr msr-thin text-[18px] text-emerald-300">verified_user</span>
            Bonnes pratiques
          </div>
          <ul className="mt-3 space-y-2 text-[11px] text-slate-200/90">
            <li>• Limitez les modules sensibles aux rôles en confiance.</li>
            <li>• Révisez les accès à chaque changement d’équipe.</li>
            <li>• Exportez le journal avant toute mise en production.</li>
          </ul>
        </div>

        <div className="rounded-2xl bg-white/65 p-5 ring-1 ring-black/10 shadow-sm">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-900">
            <span className="msr msr-thin text-[18px] text-[#5f7ec4]">history_edu</span>
            Historique des ajustements
          </div>
          <ul className="mt-3 space-y-3 text-[11px] leading-relaxed text-slate-500">
            <li>
              <strong className="text-slate-700">Leila M.</strong> a verrouillé l’accès <span className="font-medium text-slate-700">Accueil</span> pour les Global Managers
              <span className="text-slate-400"> · il y a 2 jours</span>.
            </li>
            <li>
              <strong className="text-slate-700">Amine M.</strong> a limité <span className="font-medium text-slate-700">Sabaya Copilot</span> aux seuls Admins
              <span className="text-slate-400"> · 12 septembre</span>.
            </li>
            <li>
              <strong className="text-slate-700">Audit Supabase</strong> a confirmé la restriction des <span className="font-medium text-slate-700">KPI inventaires</span> pour Charifa Beauty
              <span className="text-slate-400"> · 7 septembre</span>.
            </li>
          </ul>
          <button
            type="button"
            disabled={disableInteractions}
            className={`mt-4 inline-flex h-8 items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 text-[11px] text-slate-600 transition ${
              disableInteractions ? 'cursor-not-allowed opacity-60' : 'hover:border-slate-300 hover:bg-white'
            }`}
          >
            <span className="msr msr-thin text-[16px]">download</span>
            Exporter le journal
          </button>
        </div>
      </div>
    </div>
  )
}

function TeamMemberRow({
  member,
  roleLookup,
  onCancelInvite,
  onDelete,
  disableActions = false,
  isCurrentUser = false,
}: {
  member: TeamMember
  roleLookup: Record<RoleId, RolePreset>
  onCancelInvite?: (member: TeamMember) => void
  onDelete?: (member: TeamMember) => void
  disableActions?: boolean
  isCurrentUser?: boolean
}) {
  const roleId = ROLE_CODE_TO_ID[member.role_code] ?? null
  const role = roleId ? roleLookup[roleId] ?? ROLE_PRESET_LOOKUP[roleId] : null
  const statusStyle = TEAM_MEMBER_STATUS_STYLE[member.status] ?? TEAM_MEMBER_STATUS_STYLE.invited
  const invitedLabel = formatShortDate(member.invited_at)
  const lastSignInLabel = formatShortDate(member.last_sign_in_at, 'Jamais')
  const canCancelInvite = member.status === 'invited' && typeof onCancelInvite === 'function'
  const canDelete = member.status !== 'invited' && typeof onDelete === 'function' && !isCurrentUser
  const actionDisabled = disableActions || false

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3 shadow-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="truncate text-[12px] font-semibold text-slate-900">{member.full_name || member.email}</div>
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 text-[10px] font-medium text-slate-600">
            <span className="msr msr-thin text-[13px] text-slate-500">workspace_premium</span>
            {role?.name ?? member.role_code}
          </span>
        </div>
        <div className="mt-1 truncate text-[11px] text-slate-500">{member.email}</div>
      </div>
      <div className="min-w-[180px] text-right">
        <span className={`inline-flex h-6 items-center justify-end gap-2 rounded-full px-3 text-[10px] font-medium ${statusStyle.badge}`}>
          <span className={`h-2 w-2 rounded-full ${statusStyle.dot}`} />
          {statusStyle.label}
        </span>
        <div className="mt-1 text-[10px] leading-4 text-slate-400">
          Invité le {invitedLabel}
          <br />
          Dernière connexion : {lastSignInLabel}
        </div>
        {canCancelInvite ? (
          <button
            type="button"
            onClick={() => onCancelInvite?.(member)}
            className="mt-2 inline-flex h-7 items-center justify-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 text-[10px] font-medium text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={actionDisabled}
          >
            <span className="msr msr-thin text-[14px]">cancel</span>
            Retirer
          </button>
        ) : canDelete ? (
          <button
            type="button"
            onClick={() => onDelete?.(member)}
            className="mt-2 inline-flex h-7 items-center justify-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 text-[10px] font-medium text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={actionDisabled}
          >
            <span className="msr msr-thin text-[14px]">delete</span>
            Supprimer
          </button>
        ) : isCurrentUser ? (
          <div className="mt-2 text-[10px] font-medium text-slate-400">Votre session actuelle</div>
        ) : null}
      </div>
    </div>
  )
}

type InviteUserDialogProps = {
  open: boolean
  defaultRole: RoleId
  onClose: () => void
  onSuccess: (result: InviteResult) => void
  onError: (message: string) => void
}

function InviteUserDialog({ open, defaultRole, onClose, onSuccess, onError }: InviteUserDialogProps) {
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [roleId, setRoleId] = useState<RoleId>(defaultRole)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setEmail('')
    setFullName('')
    setRoleId(defaultRole)
    setError(null)
  }, [defaultRole, open])

  if (!open || typeof document === 'undefined') return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setError('Renseignez une adresse e-mail valide.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const redirectEnv = import.meta.env.VITE_AUTH_INVITE_REDIRECT?.trim()
      const redirectTo =
        redirectEnv && redirectEnv.length
          ? redirectEnv
          : typeof window !== 'undefined'
            ? `${window.location.origin.replace(/\/$/, '')}/login`
            : undefined
      const { data, error: fnError } = await supabase.functions.invoke<{
        success?: boolean
        invitationSent?: boolean
        status?: TeamMemberStatus
        message?: string
        inviteError?: string | null
      }>('team-invite', {
        body: {
          email: trimmedEmail,
          fullName: fullName.trim() || undefined,
          roleCode: ROLE_ID_TO_CODE[roleId],
          redirectTo,
        },
      })

      if (fnError) {
        console.error('[Settings] team-invite failed', fnError)
        const message = fnError.message ?? 'Envoi impossible. Vérifiez Supabase.'
        setError(message)
        onError(message)
        return
      }

      if (!data || data.success !== true || !data.status || !data.message) {
        const message = data?.message ?? "Réponse inattendue de la fonction d'invitation."
        setError(message)
        onError(message)
        return
      }

      const status: TeamMemberStatus = (['invited', 'active', 'suspended'] as const).includes(data.status as TeamMemberStatus)
        ? (data.status as TeamMemberStatus)
        : 'invited'

      onSuccess({
        invitationSent: Boolean(data.invitationSent),
        status,
        message: data.message,
        inviteError: data.inviteError,
      })
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-900/40 backdrop-blur"
      onClick={() => {
        if (!submitting) onClose()
      }}
      role="presentation"
    >
      <div
        className="w-[340px] max-w-[90%] rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-4 flex items-center gap-2 text-[14px] font-semibold text-slate-900">
          <span className="msr msr-thin text-[20px] text-[#5f7ec4]">person_add</span>
          Inviter un utilisateur
        </div>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <label htmlFor="invite-email" className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              E-mail professionnel
            </label>
            <input
              id="invite-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[12px] text-slate-800 shadow-inner focus:border-[#5f7ec4]/60 focus:outline-none focus:ring-2 focus:ring-[#5f7ec4]/25"
              placeholder="nom.prenom@sabaya.co"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="invite-fullname" className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Nom & prénom (optionnel)
            </label>
            <input
              id="invite-fullname"
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[12px] text-slate-800 shadow-inner focus:border-[#5f7ec4]/60 focus:outline-none focus:ring-2 focus:ring-[#5f7ec4]/25"
              placeholder="Amina El Mansouri"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="invite-role" className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Rôle attribué
            </label>
            <div className="relative">
              <select
                id="invite-role"
                value={roleId}
                onChange={(event) => setRoleId(event.target.value as RoleId)}
                className="w-full appearance-none rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[12px] text-slate-800 shadow-inner focus:border-[#5f7ec4]/60 focus:outline-none focus:ring-2 focus:ring-[#5f7ec4]/25"
              >
                {ROLE_PRESETS.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400">
                <span className="msr msr-thin text-[16px]">expand_more</span>
              </span>
            </div>
          </div>

          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-600">
              <span className="msr msr-thin mr-1 text-[14px]">error</span>
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (!submitting) onClose()
              }}
              className="h-8 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-medium text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-800"
              disabled={submitting}
            >
              Annuler
            </button>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[#5f7ec4] px-4 text-[12px] font-semibold text-white shadow-sm transition hover:bg-[#4b6cba] disabled:cursor-not-allowed disabled:opacity-70"
              disabled={submitting}
            >
              <span className="msr msr-thin text-[16px]">{submitting ? 'hourglass_top' : 'send'}</span>
              {submitting ? 'Invitation…' : 'Envoyer l’invitation'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

function formatShortDate(value?: string | null, fallback = '—') {
  if (!value) return fallback
  try {
    return new Date(value).toLocaleDateString('fr-MA', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    })
  } catch (error) {
    console.error('[Settings] Date formatting failed', value, error)
    return fallback
  }
}

function PermissionToggle({
  enabled,
  onChange,
  label,
  disabled = false,
}: { enabled: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-disabled={disabled}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (disabled) return
        onChange()
      }}
      className={`relative inline-flex h-7 w-12 items-center rounded-full px-1 transition-colors ${
        disabled
          ? 'cursor-not-allowed bg-slate-200/80 opacity-60'
          : enabled
            ? 'bg-emerald-500 hover:bg-emerald-600'
            : 'bg-slate-200 hover:bg-slate-300'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 transform ${
          enabled ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  )
}
