import { ConfirmDeleteDialog } from '@/shared/components/ConfirmDeleteDialog'
import { NumberInput } from '@/shared/components/NumberInput'
import { Select, type Option } from '@/shared/components/Select'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { supabase } from '@/shared/supabase/client'
import { formatPhoneNumber, normalizePhoneDigits } from '@/shared/utils/phone'
import { exportContactsToExcel } from '@/shared/utils/excel'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Contact = {
  id: string
  nom: string
  societe: string
  categorie: string
  tel: string
  telFormatted: string
  email: string
  ville?: string
  adresse?: string
  fonction?: string
  ice?: string
  situation?: string
  created_at?: string
}

export type ContactPayload = {
  nom: string
  societe: string
  categorie: string
  tel: string
  email: string
  adresse?: string
  fonction?: string
  ice?: string
  ville: string
  situation?: string
}

export type ContactFormInitialValues = Partial<ContactPayload> & { telFormatted?: string }

type ContactFilters = {
  categories: string[]
  fonctions: string[]
}

const MAD_FORMATTER = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const THOUSANDS_PATTERN = /[\u00A0\u202F\s.'’]/g

const DEFAULT_FILTERS: ContactFilters = {
  categories: [],
  fonctions: [],
}

const CATEGORY_LABEL_TO_TYPE: Record<string, string> = {
  'E-commerce': 'e-commerce',
  Beauty: 'beauty',
  Grossistes: 'grossiste',
  'Équipe': 'equipe',
  Fournisseurs: 'fournisseur',
  Prestataire: 'prestataire',
  Consignation: 'consignation',
}

const TYPE_TO_CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(CATEGORY_LABEL_TO_TYPE).map(([label, type]) => [type, label])
)

const mapCategoryLabelToType = (label: string | undefined | null): string => {
  if (!label) return 'client'
  const normalized = label.trim()
  return CATEGORY_LABEL_TO_TYPE[normalized] ?? 'client'
}

const mapTypeToCategory = (type: string | undefined | null): string => {
  if (!type) return 'E-commerce'
  return TYPE_TO_CATEGORY_LABEL[type] ?? 'E-commerce'
}

const FUNCTION_OPTIONS = [
  'Directeur Général',
  'Directeur Financier',
  'Directeur Commercial',
  'Employé',
  'Secrétaire',
  'Livreur',
  'Pharmacien',
  'Responsable parapharmacie',
  'Gérant·e parfumerie',
  'Responsable magasin',
  "Responsable d'Achat",
  'Grossiste',
  'Influenceuse',
  'Fabricant',
  'Laboratoire',
  'Distributeur',
] as const

function formatMadValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  const numeric =
    typeof value === 'number'
      ? value
      : Number(String(value).replace(THOUSANDS_PATTERN, '').replace(',', '.'))
  if (!Number.isFinite(numeric)) return ''
  return MAD_FORMATTER.format(numeric)
}

function parseSituationToNumber(value?: string | null): number | null {
  if (value === null || value === undefined) return null
  const normalized = value.replace(THOUSANDS_PATTERN, '').replace(',', '.').trim()
  if (!normalized) return 0
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

function trimOrNull(value?: string | null): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed ? trimmed : null
  }
  return null
}

function cryptoRandomId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID()
    }
  } catch {}
  return `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function mapRowToContact(row: any): Contact {
  const fallbackId = cryptoRandomId()
  const fullName = row?.display_name ?? row?.full_name ?? row?.nom ?? ''
  const categoryLabel = mapTypeToCategory(row?.type ?? row?.category)
  const company = row?.company_name ?? row?.company ?? row?.societe ?? ''
  const phone = row?.phone ?? row?.tel ?? ''
  const normalizedPhone = normalizePhoneDigits(String(phone ?? ''))
  const formattedPhone = normalizedPhone ? formatPhoneNumber(normalizedPhone) : String(phone ?? '').trim()
  const email = row?.email ?? ''
  const solde = typeof row?.solde_initial === 'number' ? row.solde_initial : row?.initial_balance_mad ?? 0
  const isCredit = row?.solde_initial_is_credit ?? true
  const signedSolde = isCredit ? solde : -solde
  const contact: Contact = {
    id: String(row?.id ?? fallbackId),
    nom: String(fullName ?? '').trim() || 'Contact',
    societe: String(company ?? '').trim(),
    categorie: categoryLabel,
    tel: normalizedPhone || String(phone ?? '').trim(),
    telFormatted: formattedPhone,
    email: String(email ?? '').trim(),
    fonction: trimOrNull(row?.role_title ?? row?.role ?? row?.fonction) ?? undefined,
    ice: trimOrNull(row?.ice) ?? undefined,
    ville: trimOrNull(row?.city ?? row?.ville) ?? undefined,
    adresse: trimOrNull(row?.address ?? row?.adresse) ?? undefined,
    situation: formatMadValue(signedSolde),
    created_at: row?.created_at ? new Date(row.created_at).toLocaleDateString('fr-FR') : undefined,
  }
  return contact
}

function sortContacts(list: Contact[]): Contact[] {
  return [...list].sort((a, b) =>
    a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true })
  )
}

export function buildContactRecord(payload: ContactPayload, opts?: { id?: string }) {
  const phoneDigits = normalizePhoneDigits(payload.tel)
  const rawSolde = parseSituationToNumber(payload.situation) ?? 0
  const isCredit = rawSolde >= 0
  const record: Record<string, any> = {
    display_name: payload.nom.trim(),
    company_name: trimOrNull(payload.societe),
    type: mapCategoryLabelToType(payload.categorie),
    phone: phoneDigits || null,
    email: trimOrNull(payload.email),
    role_title: trimOrNull(payload.fonction),
    ice: trimOrNull(payload.ice),
    city: trimOrNull(payload.ville),
    address: trimOrNull(payload.adresse),
    note: null,
    solde_initial: Math.abs(rawSolde),
    solde_initial_is_credit: isCredit,
  }
  if (opts?.id) record.id = opts.id
  return record
}

function categoryDotClass(c: string) {
  const map: Record<string, string> = {
    'E-commerce': 'bg-sky-500/80',
    'Beauty': 'bg-pink-500/80',
    'Grossistes': 'bg-violet-500/80',
    'Équipe': 'bg-emerald-500/80',
    'Fournisseurs': 'bg-amber-500/80',
    'Prestataire': 'bg-sky-600/80',
    'Consignation': 'bg-slate-700/80',
  }
  return map[c] ?? 'bg-slate-500/80'
}

type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
  editIconSymbol?: string
}

export function ContactsWindow({ open, openSignal = 0, onClose, editIconSymbol = 'draw' }: Props) {
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)
  const tabs = ['Tous', 'Clients', 'Fournisseurs', 'Équipe'] as const
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>('Tous')
  const [query, setQuery] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState<ContactFilters>(() => ({ ...DEFAULT_FILTERS }))
  const filtersRef = useRef<HTMLDivElement | null>(null)
  const filterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [filterPopoverMetrics, setFilterPopoverMetrics] = useState<
    | {
        popoverLeft: number
        popoverTop: number
        anchorRect: { left: number; top: number; width: number; height: number }
        viewport: { width: number; height: number }
        buttonStyles: {
          fontSize?: string
          lineHeight?: string
          gap?: string
          paddingTop?: string
          paddingBottom?: string
          paddingLeft?: string
          paddingRight?: string
          borderRadius?: string
          iconWidth?: string
          iconHeight?: string
        } | null
        badgeStyles: {
          fontSize?: string
          lineHeight?: string
          paddingInline?: string
          paddingLeft?: string
          paddingRight?: string
          minWidth?: string
          height?: string
          borderRadius?: string
        } | null
        buttonBox: { width: number; height: number }
        buttonScale: { x: number; y: number }
      }
    | null
  >(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const contactsRef = useRef<Contact[]>([])
  const [loadingRemote, setLoadingRemote] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set())
  const [edit, setEdit] = useState<Contact | null>(null)
  const [bumpTous, setBumpTous] = useState(false)
  const [pendingDeleteContact, setPendingDeleteContact] = useState<Contact | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = contacts
    // Filter by tab
    if (activeTab !== 'Tous') {
      if (activeTab === 'Clients') {
        const clientCats = new Set(['E-commerce', 'Beauty', 'Grossistes', 'Consignation'])
        list = list.filter((c) => clientCats.has(c.categorie))
      } else if (activeTab === 'Fournisseurs') {
        list = list.filter((c) => c.categorie === 'Fournisseurs' || c.categorie === 'Prestataire')
      } else if (activeTab === 'Équipe') {
        list = list.filter((c) => c.categorie === 'Équipe')
      }
    }
    // Filter by search query
    if (q) {
      list = list.filter((c) =>
        [c.nom, c.societe, c.categorie, c.tel, c.telFormatted, c.email, c.ville ?? '', c.situation ?? ''].some((v) =>
          v.toLowerCase().includes(q)
        )
      )
    }
    if (filters.categories.length) {
      list = list.filter((c) => filters.categories.includes((c.categorie ?? '').trim()))
    }
    if (filters.fonctions.length) {
      list = list.filter((c) => filters.fonctions.includes((c.fonction ?? '').trim()))
    }
    return list
  }, [contacts, query, activeTab, filters])

  const {
    scrollRef,
    trackRef,
    scrollMetrics,
    scrollbarActive,
    draggingScrollbar,
    hoveringScrollbar,
    handleScroll,
    handleTrackPointerEnter,
    handleTrackPointerLeave,
    handleThumbPointerDown,
  } = useMacScrollbar({
    dependencies: [
      filtered.length,
      contacts.length,
      activeTab,
      query,
      filters.categories.join('|'),
      filters.fonctions.join('|'),
    ],
  })

  const activeFiltersCount = useMemo(() => filters.categories.length + filters.fonctions.length, [filters])
  const hasActiveFilters = activeFiltersCount > 0

  const categoryOptions = useMemo(() => {
    const set = new Set<string>()
    contacts.forEach((c) => {
      const value = (c.categorie ?? '').trim()
      if (value) set.add(value)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))
  }, [contacts])

  const fonctionOptions = useMemo(() => {
    const set = new Set<string>()
    contacts.forEach((c) => {
      const value = (c.fonction ?? '').trim()
      if (value) set.add(value)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))
  }, [contacts])
  const [categorySearch, setCategorySearch] = useState('')
  const [fonctionSearch, setFonctionSearch] = useState('')
  const filteredCategoryOptions = useMemo(() => {
    const q = categorySearch.trim().toLowerCase()
    if (!q) return categoryOptions
    return categoryOptions.filter((value) => value.toLowerCase().includes(q))
  }, [categoryOptions, categorySearch])
  const filteredFonctionOptions = useMemo(() => {
    const q = fonctionSearch.trim().toLowerCase()
    if (!q) return fonctionOptions
    return fonctionOptions.filter((value) => value.toLowerCase().includes(q))
  }, [fonctionOptions, fonctionSearch])
  useEffect(() => {
    if (!filtersOpen) {
      setCategorySearch('')
      setFonctionSearch('')
    }
  }, [filtersOpen])

  const pillBaseClass =
    'rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all duration-200 ease-out shadow-[0_2px_6px_rgba(15,23,42,0.08)] backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'
  const listButtonBaseClass =
    'flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-[13px] font-medium transition-all duration-200 ease-out shadow-[0_1px_4px_rgba(15,23,42,0.08)] bg-white/80 backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'
  const filterSearchInputClass =
    'h-8 w-full rounded-2xl border border-slate-200 bg-white/80 pl-8 pr-3 text-[11px] text-slate-700 placeholder-slate-400 outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-200'

  const filterButtonClassName = `inline-flex items-center gap-1 h-7 px-3 rounded-2xl border text-[12px] transition-colors ${
    filtersOpen || hasActiveFilters
      ? 'border-slate-300 bg-blue-100/60 text-blue-600 hover:bg-blue-100'
      : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
  }`

  const updateFilterPopoverCoords = useCallback(() => {
    if (typeof window === 'undefined') return
    const anchorEl = filtersRef.current
    if (!anchorEl) return
    const anchor = anchorEl.getBoundingClientRect()
    const button = anchorEl.querySelector('button') as HTMLButtonElement | null
    let buttonStyles: {
      fontSize?: string
      lineHeight?: string
      gap?: string
      paddingTop?: string
      paddingBottom?: string
      paddingLeft?: string
      paddingRight?: string
      borderRadius?: string
      iconWidth?: string
      iconHeight?: string
    } | null = null
    let badgeStyles: {
      fontSize?: string
      lineHeight?: string
      paddingInline?: string
      paddingLeft?: string
      paddingRight?: string
      minWidth?: string
      height?: string
      borderRadius?: string
    } | null = null
    let buttonBox: { width: number; height: number } | null = null
    let buttonScale: { x: number; y: number } | null = null
    if (button) {
      const computed = window.getComputedStyle(button)
      const icon = button.querySelector('svg') as SVGElement | null
      const iconComputed = icon ? window.getComputedStyle(icon) : null
      buttonStyles = {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        gap: computed.columnGap || computed.gap,
        paddingTop: computed.paddingTop,
        paddingBottom: computed.paddingBottom,
        paddingLeft: computed.paddingLeft,
        paddingRight: computed.paddingRight,
        borderRadius: computed.borderRadius,
        iconWidth: iconComputed?.width,
        iconHeight: iconComputed?.height,
      }
      const badge = button.querySelector('[data-filter-count]') as HTMLElement | null
      if (badge) {
        const badgeComputed = window.getComputedStyle(badge)
        badgeStyles = {
          fontSize: badgeComputed.fontSize,
          lineHeight: badgeComputed.lineHeight,
          paddingInline: badgeComputed.paddingInline,
          paddingLeft: badgeComputed.paddingLeft,
          paddingRight: badgeComputed.paddingRight,
          minWidth: badgeComputed.minWidth,
          height: badgeComputed.height,
          borderRadius: badgeComputed.borderRadius,
        }
      }
      const naturalWidth = button.offsetWidth || anchor.width
      const naturalHeight = button.offsetHeight || anchor.height
      const safeWidth = naturalWidth || anchor.width || 1
      const safeHeight = naturalHeight || anchor.height || 1
      const scaleX = safeWidth ? anchor.width / safeWidth : 1
      const scaleY = safeHeight ? anchor.height / safeHeight : 1
      buttonBox = {
        width: safeWidth,
        height: safeHeight,
      }
      buttonScale = {
        x: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
        y: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
      }
    }

    if (!buttonBox) {
      buttonBox = { width: anchor.width || 1, height: anchor.height || 1 }
    }
    if (!buttonScale) {
      buttonScale = { x: 1, y: 1 }
    }

    setFilterPopoverMetrics({
      popoverLeft: anchor.left + anchor.width / 2,
      popoverTop: anchor.bottom + 12,
      anchorRect: {
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        height: anchor.height,
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      buttonStyles,
      badgeStyles,
      buttonBox,
      buttonScale,
    })
  }, [])

  const toggleListFilter = useCallback(
    (key: 'categories' | 'fonctions', value: string) => {
      setFilters((prev) => {
        const list = prev[key]
        const exists = list.includes(value)
        const next = exists ? list.filter((item) => item !== value) : [...list, value]
        return { ...prev, [key]: next }
      })
    },
    []
  )

  const clearFilters = useCallback(() => {
    setFilters(() => ({ ...DEFAULT_FILTERS }))
  }, [])


  useEffect(() => {
    if (open) setMinimized(false)
  }, [open])

  useEffect(() => {
    if (!filtersOpen) return
    function onDocClick(ev: MouseEvent) {
      const target = ev.target as Node
      if (filtersRef.current?.contains(target)) return
      if (filterPopoverRef.current?.contains(target)) return
      setFiltersOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setFiltersOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [filtersOpen])

  useEffect(() => {
    if (!filtersOpen) {
      setFilterPopoverMetrics(null)
      return
    }
    updateFilterPopoverCoords()
    const handle = () => updateFilterPopoverCoords()
    window.addEventListener('resize', handle)
    window.addEventListener('scroll', handle, true)
    return () => {
      window.removeEventListener('resize', handle)
      window.removeEventListener('scroll', handle, true)
    }
  }, [filtersOpen, updateFilterPopoverCoords])

  useEffect(() => {
    contactsRef.current = contacts
  }, [contacts])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const load = async () => {
      setLoadingRemote(true)
      setFetchError(null)
      try {
        const { data, error } = await supabase
          .from('contacts')
          .select(
            'id,display_name,company_name,type,phone,email,role_title,ice,city,address,note,solde_initial,solde_initial_is_credit,created_at'
          )
          .order('created_at', { ascending: false })
        if (error) throw error
        const remoteList = sortContacts((data ?? []).map(mapRowToContact))
        if (!cancelled) {
          setContacts(remoteList)
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Supabase contacts fetch failed', err)
          setFetchError('Impossible de synchroniser les contacts pour le moment.')
        }
      } finally {
        if (!cancelled) setLoadingRemote(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [open])

  const upsertContact = useCallback((contact: Contact) => {
    setContacts((prev) => {
      const map = new Map(prev.map((c) => [c.id, c]))
      map.set(contact.id, contact)
      return sortContacts(Array.from(map.values()))
    })
  }, [])

  const handleCreateContact = useCallback(
    async (payload: ContactPayload) => {
      setFetchError(null)
      const record = buildContactRecord(payload)
      const { data, error } = await supabase
        .from('contacts')
        .insert(record)
        .select()
        .maybeSingle()
      if (error) throw error
      const created = mapRowToContact(data ?? record)
      upsertContact(created)
    },
    [upsertContact]
  )

  const handleUpdateContact = useCallback(
    async (id: string, payload: ContactPayload) => {
      setFetchError(null)
      const record = buildContactRecord(payload, { id })
      const { data, error } = await supabase
        .from('contacts')
        .update(record)
        .eq('id', id)
        .select()
        .maybeSingle()
      if (error) throw error
      const updated = mapRowToContact(data ?? record)
      upsertContact(updated)
    },
    [upsertContact]
  )

  const handleDeleteContact = useCallback(
    async (contact: Contact) => {
      setFetchError(null)
      setDeletingIds((prev) => {
        const next = new Set(prev)
        next.add(contact.id)
        return next
      })
      try {
        const { error } = await supabase.from('contacts').delete().eq('id', contact.id)
        if (error) throw error
        setContacts((prev) => prev.filter((c) => c.id !== contact.id))
      } catch (err) {
        console.error('Supabase contacts delete failed', err)
        setFetchError('Suppression impossible pour le moment. Réessayez plus tard.')
      } finally {
        setDeletingIds((prev) => {
          const next = new Set(prev)
          next.delete(contact.id)
          return next
        })
      }
    },
    []
  )

  const confirmContactDeletion = useCallback(async () => {
    if (!pendingDeleteContact) return
    setConfirmingDelete(true)
    try {
      await handleDeleteContact(pendingDeleteContact)
      setPendingDeleteContact(null)
    } finally {
      setConfirmingDelete(false)
    }
  }, [pendingDeleteContact, handleDeleteContact])
  // Also unminimize whenever the dock icon is clicked again
  useEffect(() => {
    if (open) {
      if (minimized) setRestoreKey((k) => k + 1)
      setMinimized(false)
    }
  }, [openSignal])

  if (!open || minimized) return null

  return (
    <>
      <MacWindow
      title="Contacts"
      dockId="contacts"
      restoreSignal={restoreKey}
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
    >
      {/* Contenu: onglets en haut, tableau pleine largeur */}
      <div className="flex h-full flex-col pl-6 pr-4">
        {/* Toolbar with tabs + actions */}
        <div className="flex items-center justify-between py-2 bg-transparent">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
              {tabs.map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setActiveTab(t)
                    if (t === 'Tous') { setBumpTous(true); setTimeout(() => setBumpTous(false), 180) }
                  }}
                  className={`h-7 px-3 text-[12px] rounded-2xl transition-colors ${ t==='Tous' && bumpTous ? 'tap-bump' : '' } ${
                    activeTab === t
                      ? 'bg-white/70 text-slate-900 shadow'
                      : 'text-slate-700 hover:bg-black/10'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const exportData = filtered.map((contact) => ({
                  name: contact.nom,
                  company: contact.societe,
                  category: contact.categorie,
                  phone: contact.telFormatted || formatPhoneNumber(contact.tel),
                  email: contact.email,
                  fonction: contact.fonction,
                  ville: contact.ville,
                  adresse: contact.adresse,
                  ice: contact.ice,
                  situation: contact.situation,
                  created_at: contact.created_at,
                }))
                await exportContactsToExcel(exportData, 'contacts_sabaya')
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-emerald-700/50 bg-emerald-700/70 text-emerald-50 shadow-sm transition-colors hover:bg-emerald-700/80 active:bg-emerald-800/80 focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
              aria-label="Exporter en Excel"
            >
              <svg
                viewBox="0 0 20 20"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="6.5" />
                <path d="M10 6.25v5.5" />
                <path d="M12.75 9.75 10 12.25 7.25 9.75" />
              </svg>
            </button>
            <div className="relative" ref={filtersRef}>
              <button
                type="button"
                onClick={() => {
                  if (!filtersOpen) updateFilterPopoverCoords()
                  setFiltersOpen((openState) => !openState)
                }}
                aria-haspopup="true"
                aria-expanded={filtersOpen}
                className={filterButtonClassName}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="w-3.5 h-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 6h14M6 10h8M8 14h4" />
                </svg>
                <span>Filtrer</span>
                {hasActiveFilters && (
                  <span
                    data-filter-count
                    className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                  >
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>
            {filtersOpen && filterPopoverMetrics &&
              createPortal(
                (() => {
                  const {
                    buttonScale,
                    buttonBox,
                    anchorRect,
                    buttonStyles,
                    badgeStyles,
                    popoverLeft,
                    popoverTop,
                  } = filterPopoverMetrics
                  const hasScale =
                    Math.abs(buttonScale.x - 1) > 0.001 ||
                    Math.abs(buttonScale.y - 1) > 0.001
                  return (
                    <>
                      <div
                        className="fixed inset-0 z-[110] bg-slate-900/15 supports-[backdrop-filter]:bg-slate-900/10 backdrop-blur-[9px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
                        onClick={() => setFiltersOpen(false)}
                      />
                      <div
                        className="fixed z-[122]"
                        style={{
                          left: anchorRect.left,
                          top: anchorRect.top,
                          width: buttonBox.width,
                          height: buttonBox.height,
                          transform: hasScale
                            ? `scale(${buttonScale.x}, ${buttonScale.y})`
                            : undefined,
                          transformOrigin: hasScale ? 'top left' : undefined,
                        }}
                      >
                        <button
                          type="button"
                          className={`${filterButtonClassName} w-full h-full justify-center`}
                          style={{
                            fontSize: buttonStyles?.fontSize,
                            lineHeight: buttonStyles?.lineHeight,
                            gap: buttonStyles?.gap,
                            paddingTop: buttonStyles?.paddingTop,
                            paddingBottom: buttonStyles?.paddingBottom,
                            paddingLeft: buttonStyles?.paddingLeft,
                            paddingRight: buttonStyles?.paddingRight,
                            borderRadius: buttonStyles?.borderRadius,
                          }}
                          onClick={() => setFiltersOpen(false)}
                        >
                          <svg
                            viewBox="0 0 20 20"
                            className="w-3.5 h-3.5"
                            style={{
                              width: buttonStyles?.iconWidth,
                              height: buttonStyles?.iconHeight,
                            }}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M3 6h14M6 10h8M8 14h4" />
                          </svg>
                          <span>Filtrer</span>
                          {hasActiveFilters && (
                            <span
                              data-filter-count
                              className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                              style={{
                                fontSize: badgeStyles?.fontSize,
                                lineHeight: badgeStyles?.lineHeight,
                                paddingInline: badgeStyles?.paddingInline,
                                paddingLeft: badgeStyles?.paddingLeft,
                                paddingRight: badgeStyles?.paddingRight,
                                minWidth: badgeStyles?.minWidth,
                                height: badgeStyles?.height,
                                borderRadius: badgeStyles?.borderRadius,
                              }}
                            >
                              {activeFiltersCount}
                            </span>
                          )}
                        </button>
                      </div>
                      <div
                        ref={filterPopoverRef}
                        className="pointer-events-auto fixed z-[120] w-[640px] origin-top transform -translate-x-1/2 scale-[0.94] rounded-3xl bg-white/75 p-6 text-slate-800 shadow-[0_32px_80px_-32px_rgba(15,23,42,0.55)] ring-1 ring-black/5 backdrop-blur-2xl flex flex-col items-stretch text-center gap-5"
                        style={{ left: popoverLeft, top: popoverTop }}
                      >
                        <div className="max-h-[368px] w-full overflow-y-auto pr-1.5">
                          <div className="grid grid-cols-2 gap-5 items-start">
                          <section className="space-y-2.5">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Catégorie</p>
                            {categoryOptions.length ? (
                              <>
                                <div className="relative">
                                  <svg
                                    viewBox="0 0 20 20"
                                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    <circle cx="9" cy="9" r="6" />
                                    <path d="M13.5 13.5L17 17" />
                                  </svg>
                                  <input
                                    type="search"
                                    className={filterSearchInputClass}
                                    placeholder="Rechercher une catégorie"
                                    value={categorySearch}
                                    onChange={(e) => setCategorySearch(e.target.value)}
                                  />
                                </div>
                                {filteredCategoryOptions.length ? (
                                  <div className="flex flex-wrap justify-center gap-3 rounded-[28px] border border-slate-200/80 bg-white/75 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                    {filteredCategoryOptions.map((value) => {
                                      const active = filters.categories.includes(value)
                                      return (
                                        <button
                                          type="button"
                                          key={value}
                                          onClick={() => toggleListFilter('categories', value)}
                                          className={`${pillBaseClass} ${
                                            active
                                              ? 'border-blue-300/80 bg-gradient-to-br from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_10px_24px_-12px_rgba(59,130,246,0.55)]'
                                              : 'border-transparent bg-white/70 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                          }`}
                                        >
                                          <span className="inline-flex items-center gap-2">
                                            <span className={`h-2.5 w-2.5 rounded-full ${categoryDotClass(value)}`} />
                                            <span className="truncate max-w-[140px]">{value}</span>
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <p className="mt-4 text-[12px] text-slate-400">Aucun résultat trouvé.</p>
                                )}
                              </>
                            ) : (
                              <p className="mt-2 text-[12px] text-slate-400">Aucune catégorie enregistrée.</p>
                            )}
                          </section>

                          <section className="space-y-2.5">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Fonction</p>
                            {fonctionOptions.length ? (
                              <>
                                <div className="relative">
                                  <svg
                                    viewBox="0 0 20 20"
                                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    <circle cx="9" cy="9" r="6" />
                                    <path d="M13.5 13.5L17 17" />
                                  </svg>
                                  <input
                                    type="search"
                                    className={filterSearchInputClass}
                                    placeholder="Rechercher une fonction"
                                    value={fonctionSearch}
                                    onChange={(e) => setFonctionSearch(e.target.value)}
                                  />
                                </div>
                                {filteredFonctionOptions.length ? (
                                  <div className="rounded-[28px] border border-slate-200/80 bg-slate-50/80 px-3.5 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
                                    <div className="flex max-h-[9rem] flex-col gap-2 overflow-y-auto pr-1">
                                      {filteredFonctionOptions.map((value) => {
                                        const active = filters.fonctions.includes(value)
                                        return (
                                          <button
                                            type="button"
                                            key={value}
                                            onClick={() => toggleListFilter('fonctions', value)}
                                            className={`${listButtonBaseClass} ${
                                              active
                                                ? 'border-blue-300/80 bg-gradient-to-r from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_16px_36px_-20px_rgba(59,130,246,0.65)]'
                                                : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                            }`}
                                          >
                                            <span className="truncate text-center">{value}</span>
                                            <span
                                              className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                                                active
                                                  ? 'border-blue-400/80 bg-blue-500 text-white shadow-[0_2px_6px_rgba(59,130,246,0.4)]'
                                                  : 'border-slate-200 text-slate-400 bg-white/80'
                                              }`}
                                              aria-hidden="true"
                                            >
                                              {active ? (
                                                <svg
                                                  viewBox="0 0 20 20"
                                                  className="h-3 w-3"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  strokeWidth="2"
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                >
                                                  <path d="m5 10 3 3 7-7" />
                                                </svg>
                                              ) : (
                                                <span>—</span>
                                              )}
                                            </span>
                                          </button>
                                        )
                                      })}
                                    </div>
                                  </div>
                                ) : (
                                  <p className="mt-4 text-[12px] text-slate-400">Aucun résultat trouvé.</p>
                                )}
                              </>
                            ) : (
                              <p className="mt-2 text-[12px] text-slate-400">Aucune fonction renseignée.</p>
                            )}
                          </section>
                          </div>
                        </div>
                        <div className="rounded-2xl bg-white/70 px-5 py-2.5 text-[12px] text-slate-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] flex flex-col items-center gap-1.5">
                          <span>{hasActiveFilters ? `${activeFiltersCount} filtre${activeFiltersCount > 1 ? 's' : ''} actif${activeFiltersCount > 1 ? 's' : ''}` : 'Aucun filtre actif'}</span>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={clearFilters}
                              className="text-[12px] font-semibold text-blue-600 hover:text-blue-700"
                            >
                              Réinitialiser
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )
                })(),
                document.body
              )}
            <NewContactButton onCreate={handleCreateContact} />
            <div className="relative">
              <svg
                viewBox="0 0 20 20"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="9" cy="9" r="6" />
                <path d="M13.5 13.5L17 17" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="text-[12px] h-7 bg-white/80 border border-slate-300 rounded-2xl pl-7 pr-2 placeholder-slate-500 text-slate-900 outline-none focus:ring-2 focus:ring-slate-300"
                placeholder="Rechercher"
                aria-label="Rechercher"
              />
            </div>
          </div>
        </div>
        {(loadingRemote || fetchError) && (
          <div className="px-1 pb-1 text-[11px] flex items-center gap-3">
            {loadingRemote && <span className="text-slate-500">Synchronisation Supabase…</span>}
            {fetchError && <span className="text-rose-600">{fetchError}</span>}
          </div>
        )}
        <div className="relative flex-1 -mr-4 overflow-hidden pt-2">
          <section className="relative h-full">
            <div
              ref={scrollRef}
              className="slim-scrollbar h-full overflow-y-auto pt-0 pr-4"
              onScroll={handleScroll}
            >
              <table className="w-full table-fixed text-[10px] leading-[16px]">
                <colgroup>
                  <col className="w-[18%]" />
                  <col className="w-[15%]" />
                  <col className="w-[14%]" />
                  <col className="w-[18%]" />
                  <col className="w-[23%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="bg-transparent text-slate-700 text-[11px]">
                  <tr>
                    <th className="text-left font-semibold px-3 py-2 border-b border-black/10">Nom</th>
                    <th className="text-left font-semibold px-3 py-2 border-b border-black/10">Société</th>
                    <th className="text-left font-semibold px-3 py-2 border-b border-black/10">Catégorie</th>
                    <th className="text-left font-semibold px-3 py-2 border-b border-black/10">Téléphone</th>
                    <th className="text-left font-semibold px-3 py-2 border-b border-black/10">Email</th>
                    <th className="text-right font-semibold px-2 py-2 border-b border-black/10">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const deleting = deletingIds.has(r.id)
                    const phoneDisplay = r.telFormatted || formatPhoneNumber(r.tel)
                    return (
                      <tr key={r.id} className={`hover:bg-black/5 align-middle ${deleting ? 'opacity-60' : ''}`}>
                        <td className="px-2.5 py-2 border-b border-black/10 text-slate-900 whitespace-nowrap">
                          <span className="block truncate">{r.nom}</span>
                        </td>
                        <td className="px-2.5 py-2 border-b border-black/10 text-slate-800 whitespace-nowrap">
                          <span className="block truncate">{r.societe}</span>
                        </td>
                        <td className="px-2.5 py-2 border-b border-black/10 text-slate-800 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 max-w-full">
                            <span className={`w-[0.35rem] h-[0.35rem] rounded-full flex-none ${categoryDotClass(r.categorie)}`} />
                            <span className="truncate">{r.categorie}</span>
                          </span>
                        </td>
                        <td className="px-2.5 py-2 border-b border-black/10 text-slate-800 whitespace-nowrap">
                          <span className="block truncate">{phoneDisplay}</span>
                        </td>
                        <td className="px-2.5 py-2 border-b border-black/10 text-slate-800 whitespace-nowrap">
                          <span className="block truncate">{r.email}</span>
                        </td>
                        <td className="px-2 py-2 border-b border-black/10 text-slate-800 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button aria-label="Voir" className="inline-flex h-[18px] w-[18px] items-center justify-center text-slate-500 transition hover:text-slate-800 disabled:opacity-40 disabled:pointer-events-none" disabled={deleting}>
                              <svg viewBox="0 0 20 20" className="h-[14px] w-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M2 10s3.5-6 8-6 8 6 8 6-3.5 6-8 6-8-6-8-6Z"/>
                                <circle cx="10" cy="10" r="3" />
                              </svg>
                            </button>
                            <button
                              aria-label="Modifier"
                              className="inline-flex h-[18px] w-[18px] items-center justify-center text-slate-500 transition hover:text-slate-800 disabled:opacity-40 disabled:pointer-events-none"
                              onClick={() => setEdit(r)}
                              disabled={deleting}
                            >
                              <span className="msr msr-thin text-[9px]">edit</span>
                            </button>
                            <button
                              aria-label="Supprimer"
                              className="inline-flex h-[16px] w-[16px] items-center justify-center text-slate-500 transition hover:text-slate-800 disabled:opacity-40 disabled:pointer-events-none"
                              disabled={deleting}
                              onClick={() => {
                                if (deleting) return
                                setPendingDeleteContact(r)
                              }}
                            >
                              <span className="msr msr-thin text-[9px]">delete_outline</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {scrollMetrics.canScroll ? (
              <div
                ref={trackRef}
                className="absolute inset-y-1 flex w-6 justify-end"
                style={{ right: '5px' }}
                onPointerEnter={handleTrackPointerEnter}
                onPointerLeave={handleTrackPointerLeave}
              >
                <div
                  className={`pointer-events-auto w-1.5 rounded-full bg-slate-900/35 transition-opacity duration-150 ${draggingScrollbar ? 'cursor-grabbing' : 'cursor-grab'}`}
                  style={{
                    height: `${scrollMetrics.thumbHeight}px`,
                    transform: `translateY(${scrollMetrics.thumbTop}px)`,
                    opacity:
                      scrollMetrics.canScroll &&
                      (scrollbarActive || hoveringScrollbar || draggingScrollbar)
                        ? 1
                        : 0,
                  }}
                  onPointerDown={handleThumbPointerDown}
                />
              </div>
            ) : null}
          </section>
        </div>
        {edit && (
          <ContactFormWindow
            title="Modifier le contact"
            initial={edit}
            onCancel={() => setEdit(null)}
            onSubmit={async (payload) => {
              await handleUpdateContact(edit.id, payload)
              setEdit(null)
            }}
          />
        )}
      </div>
      </MacWindow>
      <ConfirmDeleteDialog
        open={!!pendingDeleteContact}
        title="Supprimer ce contact ?"
        message={
          pendingDeleteContact
            ? `Supprimer « ${pendingDeleteContact.nom} » retirera définitivement le contact.`
            : ''
        }
        badgeLabel="Contacts"
        cancelLabel="Annuler"
        confirmLabel="Supprimer"
        onCancel={() => {
          if (confirmingDelete) return
          setPendingDeleteContact(null)
        }}
        onConfirm={confirmContactDeletion}
        loading={confirmingDelete}
      />
    </>
  )
}
function NewContactButton({ onCreate }: { onCreate: (payload: ContactPayload) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="inline-flex items-center gap-1 text-[11px] h-7 pl-2 pr-3 rounded-2xl bg-[#0f4f92]/70 text-white shadow-sm transition-colors hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:outline-none focus:ring-2 focus:ring-[#0f4f92]/25"
        onClick={() => setOpen(true)}
        aria-label="Nouveau Contact"
      >
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 -ml-0.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3v10M3 8h10" />
        </svg>
        Nouveau Contact
      </button>
      {open && (
        <ContactFormWindow
          title="Nouveau contact"
          onCancel={() => setOpen(false)}
          onSubmit={async (payload) => {
            await onCreate(payload)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

export function ContactFormWindow({
  title,
  onCancel,
  onSubmit,
  initial,
  lockedCategory,
}: {
  title: string
  initial?: ContactFormInitialValues
  lockedCategory?: string
  onCancel: () => void
  onSubmit: (c: ContactPayload) => Promise<void>
}) {
  const initialTel = (() => {
    if (initial?.telFormatted) return initial.telFormatted
    if (initial?.tel) return formatPhoneNumber(initial.tel)
    return ''
  })()
  const [form, setForm] = useState<ContactPayload>({
    nom: initial?.nom ?? '',
    societe: initial?.societe ?? '',
    categorie: lockedCategory ?? initial?.categorie ?? 'E-commerce',
    tel: initialTel,
    email: initial?.email ?? '',
    adresse: initial?.adresse ?? '',
    fonction: initial?.fonction ?? '',
    ice: initial?.ice ?? '',
    ville: initial?.ville ?? '',
    situation: initial?.situation ?? '',
  })
  const normalizedInitialFonction = (initial?.fonction ?? '').trim()
  const initialFonctionOption = FUNCTION_OPTIONS.find((value) => value === normalizedInitialFonction)
  const [fonctionChoice, setFonctionChoice] = useState<string>(() => {
    if (!normalizedInitialFonction) return ''
    return initialFonctionOption ?? 'Autre'
  })
  const [customFonction, setCustomFonction] = useState(() =>
    initialFonctionOption ? '' : normalizedInitialFonction
  )
  const [errors, setErrors] = useState<{ [K in keyof ContactPayload]?: string }>({})
  const initialSituationNumber = parseSituationToNumber(initial?.situation) ?? 0
  const [situNeg, setSituNeg] = useState(() => initialSituationNumber < 0)
  const [situationValue, setSituationValue] = useState(() => Math.abs(initialSituationNumber))
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const inputBase =
    'w-full h-8 rounded-full bg-white/90 border border-slate-200 px-3 text-[11px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const labelBase = 'block text-[12px] text-slate-600 mb-1 pl-2'
  const fonctionSelectOptions = useMemo<Option[]>(() => {
    const base = Array.from(FUNCTION_OPTIONS, (value) => ({ value, label: value }))
    return [{ value: '', label: 'Aucune' }, ...base, { value: 'Autre', label: 'Autre' }]
  }, [])

  const updateSituationString = useCallback(
    (value: number, negative: boolean) => {
      const signed = negative ? -Math.abs(value) : Math.abs(value)
      return value ? MAD_FORMATTER.format(signed) : ''
    },
    []
  )

  const handleFonctionSelect = useCallback(
    (value: string) => {
      setFonctionChoice(value)
      if (value === 'Autre') {
        setForm((prev) => ({ ...prev, fonction: customFonction }))
        return
      }
      if (!value) {
        setCustomFonction('')
        setForm((prev) => ({ ...prev, fonction: '' }))
        return
      }
      setCustomFonction('')
      setForm((prev) => ({ ...prev, fonction: value }))
    },
    [customFonction]
  )

  const handleCustomFonctionChange = useCallback((value: string) => {
    setCustomFonction(value)
    setForm((prev) => ({ ...prev, fonction: value }))
  }, [])

  const categories = ['E-commerce', 'Beauty', 'Grossistes', 'Équipe', 'Fournisseurs', 'Prestataire', 'Consignation']
  const windowHeight = fonctionChoice === 'Autre' ? 560 : 516

  useEffect(() => {
    if (!lockedCategory) return
    setForm((prev) => ({ ...prev, categorie: lockedCategory }))
  }, [lockedCategory])

  function validate(): boolean {
    const e: typeof errors = {}
    if (!form.nom.trim()) e.nom = 'Nom requis'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    const normalizedTel = normalizePhoneDigits(form.tel)
    const signedSituation = situNeg ? -Math.abs(situationValue) : Math.abs(situationValue)
    const formattedSituation = situationValue ? MAD_FORMATTER.format(signedSituation) : ''
    const payload: ContactPayload = {
      ...form,
      nom: form.nom.trim(),
      societe: form.societe.trim(),
      categorie: form.categorie.trim(),
      tel: normalizedTel,
      email: form.email.trim(),
      adresse: (form.adresse ?? '').trim(),
      fonction: (form.fonction ?? '').trim(),
      ice: (form.ice ?? '').trim(),
      ville: (form.ville ?? '').trim(),
      situation: formattedSituation,
    }
    setForm((prev) => ({
      ...prev,
      tel: normalizedTel ? formatPhoneNumber(normalizedTel) : prev.tel,
      situation: formattedSituation,
    }))
    setSubmitting(true)
    setSubmitError(null)
    try {
      await onSubmit(payload)
    } catch (err) {
      console.error('Contact save failed', err)
      setSubmitError('Enregistrement impossible pour le moment. Réessayez plus tard.')
      return
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
        onClick={onCancel}
      />
      <MacWindow
        title={title}
        width={520}
        height={windowHeight}
        zIndex={1000}
        onClose={onCancel}
        centered
        draggable={false}
        showTitlebar={true}
        showMinimize={false}
        showMaximize={false}
        compactTitlebar={true}
      >
        <form onSubmit={handleSubmit} className="h-full text-slate-800 flex flex-col" aria-busy={submitting}>
          <div className="px-5 pt-4 pb-0 flex-1 overflow-visible min-h-0">
            <div className="w-full grid grid-cols-2 gap-x-3 gap-y-3">
              <div className="col-span-2">
                <label className={labelBase}>Nom</label>
                <input
                  className={`${inputBase} ${errors.nom ? 'border-rose-400 focus:ring-rose-200' : ''}`}
                  aria-invalid={!!errors.nom}
                  value={form.nom}
                  onChange={(e) => setForm({ ...form, nom: e.target.value })}
                  disabled={submitting}
                />
                {errors.nom && <p className="mt-1 text-[11px] text-rose-600">{errors.nom}</p>}
              </div>
              <div>
                <label className={labelBase}>Société</label>
                <input
                  className={inputBase}
                  value={form.societe}
                  onChange={(e) => setForm({ ...form, societe: e.target.value })}
                  disabled={submitting}
                />
              </div>
              <div>
                <label className={labelBase}>Catégorie</label>
                {lockedCategory ? (
                  <div className="h-8 rounded-full border border-slate-200 bg-white/70 px-4 text-[11px] font-medium text-slate-600 flex items-center">
                    {lockedCategory}
                  </div>
                ) : (
                  <Select
                    value={form.categorie}
                    onChange={(value) => setForm((prev) => ({ ...prev, categorie: value }))}
                    options={categories}
                    disabled={submitting}
                    placeholder="Sélectionner…"
                  />
                )}
              </div>
              <div>
                <label className={labelBase}>Téléphone</label>
                <input
                  className={`${inputBase} ${errors.tel ? 'border-rose-400 focus:ring-rose-200' : ''}`}
                  aria-invalid={!!errors.tel}
                  value={form.tel}
                  onChange={(e) => setForm({ ...form, tel: e.target.value })}
                  disabled={submitting}
                  placeholder="+212 6 12 34 56 78"
                  inputMode="tel"
                />
                {errors.tel && <p className="mt-1 text-[11px] text-rose-600">{errors.tel}</p>}
              </div>
              <div>
                <label className={labelBase}>Email</label>
                <input
                  className={inputBase}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  disabled={submitting}
                  inputMode="email"
                />
              </div>
              <div>
                <label className={labelBase}>Fonction</label>
                <div className="space-y-2">
                  <Select
                    className="w-full"
                    value={fonctionChoice || undefined}
                    onChange={(choice) => handleFonctionSelect(choice)}
                    options={fonctionSelectOptions}
                    placeholder="Sélectionner…"
                    disabled={submitting}
                  />
                  {fonctionChoice === 'Autre' && (
                    <input
                      className={inputBase}
                      value={customFonction}
                      onChange={(e) => handleCustomFonctionChange(e.target.value)}
                      placeholder="Préciser la fonction"
                      disabled={submitting}
                    />
                  )}
                </div>
              </div>
              <div>
                <label className={labelBase}>ICE</label>
                <input
                  className={inputBase}
                  value={form.ice ?? ''}
                  onChange={(e) => setForm({ ...form, ice: e.target.value })}
                  disabled={submitting}
                />
              </div>
              <div>
                <label className={labelBase}>Ville</label>
                <input
                  className={`${inputBase} ${errors.ville ? 'border-rose-400 focus:ring-rose-200' : ''}`}
                  aria-invalid={!!errors.ville}
                  value={form.ville ?? ''}
                  onChange={(e) => setForm({ ...form, ville: e.target.value })}
                  disabled={submitting}
                />
                {errors.ville && <p className="mt-1 text-[11px] text-rose-600">{errors.ville}</p>}
              </div>
              <div>
                <label className={labelBase}>Situation initiale (MAD)</label>
                <div className="relative">
                  <button
                    type="button"
                    className={`absolute left-1 top-1/2 -translate-y-1/2 grid h-6 w-6 place-items-center rounded-full border border-slate-200 bg-white text-[11px] ${situNeg ? 'text-rose-600' : situationValue ? 'text-emerald-600' : 'text-slate-500'} ${submitting ? 'opacity-50' : ''}`}
                    onClick={() => {
                      if (submitting) return
                      setSituNeg((prev) => {
                        const next = !prev
                        setForm((current) => ({
                          ...current,
                          situation: updateSituationString(situationValue, next),
                        }))
                        return next
                      })
                    }}
                    aria-label="Basculer signe"
                    title="Basculer signe"
                    disabled={submitting}
                  >
                    {situNeg ? '−' : '+'}
                  </button>
                  <NumberInput
                    value={situationValue}
                    onChange={(value) => {
                      const safeValue = Math.max(0, value || 0)
                      setSituationValue(safeValue)
                      setForm((prev) => ({
                        ...prev,
                        situation: updateSituationString(safeValue, situNeg),
                      }))
                    }}
                    decimals={2}
                    min={0}
                    placeholder="ex: 12000"
                    className={`${inputBase} pl-9 pr-2 ${situNeg ? 'text-rose-600' : situationValue ? 'text-emerald-600' : 'text-slate-900'} ${submitting ? 'opacity-80' : ''}`}
                  />
                </div>
              </div>
              <div className="col-span-2">
                <label className={labelBase}>Adresse</label>
                <input
                  className={inputBase}
                  value={form.adresse ?? ''}
                  onChange={(e) => setForm({ ...form, adresse: e.target.value })}
                  disabled={submitting}
                  placeholder="ex: 12 Rue Al Massira, Casablanca"
                />
              </div>
            </div>
          </div>
          {submitError && <p className="px-5 pt-2 text-[11px] text-rose-600">{submitError}</p>}
          <div className="px-5 pt-1 pb-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-8 px-4 rounded-full bg-rose-500/90 text-white text-[12px] shadow-sm hover:bg-rose-600/90 focus:outline-none focus:ring-2 focus:ring-rose-200 disabled:opacity-60 disabled:pointer-events-none"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 px-4 rounded-full bg-emerald-500/90 text-white text-[12px] shadow-sm hover:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-200 disabled:opacity-60 disabled:pointer-events-none"
            >
              {submitting ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </MacWindow>
    </>,
    document.body
  )
}
