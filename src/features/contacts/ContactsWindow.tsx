import { MacWindow } from '@/shared/components/window/MacWindow'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Contact = {
  id: string
  nom: string
  societe: string
  categorie: string
  tel: string
  email: string
  ville?: string
  situation?: string
}

type ContactPayload = Omit<Contact, 'id'>

function categoryDotClass(c: string) {
  const map: Record<string, string> = {
    'E-commerce': 'bg-sky-500/80',
    'Grossistes': 'bg-violet-500/80',
    'Partenaires': 'bg-emerald-500/80',
    'Fournisseurs': 'bg-amber-500/80',
    'Consignation': 'bg-rose-500/80',
  }
  return map[c] ?? 'bg-slate-500/80'
}

type Props = {
  open: boolean
  onClose: () => void
}

export function ContactsWindow({ open, onClose }: Props) {
  const [minimized, setMinimized] = useState(false)
  const tabs = ['Tous', 'Clients', 'Fournisseurs', 'Équipe'] as const
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>('Tous')
  const [query, setQuery] = useState('')
  const [contacts, setContacts] = useState<Contact[]>([...initialRows])
  const [edit, setEdit] = useState<Contact | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = contacts
    if (q) {
      list = list.filter((c) => [c.nom, c.societe, c.categorie, c.tel, c.email, c.ville ?? '', c.situation ?? ''].some((v) => v.toLowerCase().includes(q)))
    }
    // Placeholder: later filter by activeTab
    return list
  }, [contacts, query])
  

  useEffect(() => {
    if (open) setMinimized(false)
  }, [open])

  if (!open || minimized) return null

  return (
    <MacWindow
      title="Contacts"
      width={820}
      height={520}
      scale={1.25}
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
    >
      {/* Contenu: onglets en haut, tableau pleine largeur */}
      <div className="h-full pl-6 pr-4">
        {/* Toolbar with tabs + actions */}
        <div className="flex items-center justify-between py-2 bg-transparent">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
              {tabs.map((t) => (
                <button
                  key={t}
                  onClick={() => setActiveTab(t)}
                  className={`h-7 px-3 text-[12px] rounded-2xl transition-colors ${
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
            <NewContactButton onCreate={(payload) => setContacts((prev) => [...prev, { id: String(Date.now()), ...payload }])} />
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
        {/* Table */}
        <div className="h-[calc(100%-41px)] overflow-auto pt-2">
          <table className="w-full table-fixed text-[11px] leading-[18px]">
            <colgroup>
              <col className="w-[18%]" />
              <col className="w-[15%]" />
              <col className="w-[14%]" />
              <col className="w-[18%]" />
              <col className="w-[23%]" />
              <col className="w-[12%]" />
            </colgroup>
            <thead className="sticky top-0 bg-transparent text-slate-700">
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
              {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-black/5 align-middle">
                    <td className="px-3 py-2.5 border-b border-black/10 text-slate-900 whitespace-nowrap">
                      <span className="block truncate">{r.nom}</span>
                    </td>
                    <td className="px-3 py-2.5 border-b border-black/10 text-slate-800 whitespace-nowrap">
                      <span className="block truncate">{r.societe}</span>
                    </td>
                    <td className="px-3 py-2.5 border-b border-black/10 text-slate-800 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 max-w-full">
                        <span className={`w-1.5 h-1.5 rounded-full flex-none ${categoryDotClass(r.categorie)}`} />
                        <span className="truncate">{r.categorie}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5 border-b border-black/10 text-slate-800 whitespace-nowrap">
                      <span className="block truncate">{r.tel}</span>
                    </td>
                    <td className="px-3 py-2.5 border-b border-black/10 text-slate-800 whitespace-nowrap">
                      <span className="block truncate">{r.email}</span>
                    </td>
                    <td className="px-2 py-2.5 border-b border-black/10 text-slate-800 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <button aria-label="Voir" className="p-1 text-inherit hover:text-white">
                          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 10s3.5-6 8-6 8 6 8 6-3.5 6-8 6-8-6-8-6Z"/>
                            <circle cx="10" cy="10" r="3" />
                          </svg>
                        </button>
                        <button aria-label="Modifier" className="p-1 text-inherit hover:text-white" onClick={() => setEdit(r)}>
                          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12.5 4.5l3 3L8 15H5v-3l7.5-7.5Z"/>
                          </svg>
                        </button>
                        <button aria-label="Supprimer" className="p-1 text-inherit hover:text-red-500" onClick={() => setContacts((prev) => prev.filter((c) => c.id !== r.id))}>
                          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 6h12"/>
                            <path d="M8 6v9"/>
                            <path d="M12 6v9"/>
                            <path d="M6 6l1 10h6l1-10"/>
                            <path d="M7 6V4h6v2"/>
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {edit && (
          <ContactFormWindow
            title="Modifier le contact"
            initial={edit}
            onCancel={() => setEdit(null)}
            onSubmit={(payload) => {
              setContacts((prev) => prev.map((c) => (c.id === edit.id ? { ...c, ...payload } : c)))
              setEdit(null)
            }}
          />
        )}
      </div>
    </MacWindow>
  )
}

const initialRows = [
  { id: '1', nom: 'Amina El Mansouri', societe: 'Sabaya', categorie: 'E-commerce', tel: '+212 6 12 34 56 78', email: 'amina@sabaya.co' },
  { id: '2', nom: 'Youssef Haddad', societe: 'Haddad SARL', categorie: 'Grossistes', tel: '+212 6 23 45 67 89', email: 'y.haddad@haddad.ma' },
  { id: '3', nom: 'Samira Benali', societe: 'Benali & Co', categorie: 'Partenaires', tel: '+212 6 98 76 54 32', email: 'samira@benali.co' },
  { id: '4', nom: 'Karim B.', societe: 'KB Import', categorie: 'Fournisseurs', tel: '+212 6 55 44 33 22', email: 'kb@kbimport.ma' },
  { id: '5', nom: 'Nadia T.', societe: 'NT Consulting', categorie: 'Consignation', tel: '+212 6 77 88 99 00', email: 'nadia@ntconsulting.ma' },
] as const

function NewContactButton({ onCreate }: { onCreate: (payload: ContactPayload) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="inline-flex items-center gap-1 text-[11px] h-7 pl-2 pr-3 rounded-2xl bg-blue-500/90 text-white shadow-sm hover:bg-blue-500 active:bg-blue-600/90 focus:outline-none focus:ring-2 focus:ring-blue-400/40"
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
          onSubmit={(payload) => {
            onCreate(payload)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

function ContactFormWindow({ title, onCancel, onSubmit, initial }: { title: string; initial?: Partial<ContactPayload>; onCancel: () => void; onSubmit: (c: ContactPayload) => void }) {
  const [form, setForm] = useState<ContactPayload>({
    nom: initial?.nom ?? '',
    societe: initial?.societe ?? '',
    categorie: initial?.categorie ?? 'E-commerce',
    tel: initial?.tel ?? '',
    email: initial?.email ?? '',
    ville: initial?.ville ?? '',
    situation: initial?.situation ?? '',
  })
  const [errors, setErrors] = useState<{ [K in keyof ContactPayload]?: string }>({})
  const [situNeg, setSituNeg] = useState(() => (initial?.situation?.trim().startsWith('-') ? true : false))

  function validate(): boolean {
    const e: typeof errors = {}
    if (!form.nom.trim()) e.nom = 'Nom requis'
    if (!form.email.trim()) e.email = 'Email requis'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    const digits = extractDigits(form.situation ?? '')
    const formatted = formatFromDigits(digits, situNeg)
    onSubmit({ ...form, nom: form.nom.trim(), societe: form.societe.trim(), tel: form.tel.trim(), email: form.email.trim(), ville: (form.ville ?? '').trim(), situation: formatted })
  }

  function extractDigits(str: string): string {
    return (str || '').replace(/\D/g, '')
  }
  function digitsToNumber(digits: string, negative: boolean): number {
    const cents = parseInt(digits || '0', 10)
    const val = cents / 100
    return negative ? -val : val
  }
  function formatFromDigits(digits: string, negative: boolean): string {
    const n = digitsToNumber(digits, negative)
    return new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
  }

  const categories = ['E-commerce', 'Grossistes', 'Partenaires', 'Fournisseurs', 'Consignation']

  return createPortal(
    <>
      {/* Backdrop overlay: full-viewport, strong blur to obscure text */}
      <div
        className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
        onClick={onCancel}
      />
      <MacWindow title={title} width={520} height={480} zIndex={1000} onClose={onCancel} centered draggable={false} showTitlebar={false}>
        <form onSubmit={handleSubmit} className="h-full p-4 text-slate-800">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="block text-[12px] text-slate-600 mb-1">Nom</label>
            <input
              className={`w-full h-8 rounded-md bg-white/80 border ${errors.nom ? 'border-rose-400' : 'border-slate-300'} px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300`}
              value={form.nom}
              onChange={(e) => setForm({ ...form, nom: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Société</label>
            <input
              className="w-full h-8 rounded-md bg-white/80 border border-slate-300 px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300"
              value={form.societe}
              onChange={(e) => setForm({ ...form, societe: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Catégorie</label>
            <CategorySelect value={form.categorie} options={categories} onChange={(c) => setForm({ ...form, categorie: c })} />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Téléphone</label>
            <input
              className="w-full h-8 rounded-md bg-white/80 border border-slate-300 px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300"
              value={form.tel}
              onChange={(e) => setForm({ ...form, tel: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Email</label>
            <input
              className={`w-full h-8 rounded-md bg-white/80 border ${errors.email ? 'border-rose-400' : 'border-slate-300'} px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300`}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Ville</label>
            <input
              className="w-full h-8 rounded-md bg-white/80 border border-slate-300 px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300"
              value={form.ville ?? ''}
              onChange={(e) => setForm({ ...form, ville: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[12px] text-slate-600 mb-1">Situation initiale (MAD)</label>
            <div className="relative">
              <button
                type="button"
                className={`absolute left-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md grid place-items-center text-[12px] ${situNeg ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}
                onClick={() => setSituNeg((v) => !v)}
                aria-label="Basculer signe"
                title="Basculer signe"
              >
                {situNeg ? '−' : '+'}
              </button>
              <input
                type="text"
                inputMode="numeric"
                placeholder="ex: 12000 (pour 120,00)"
                className={`w-full h-8 rounded-md bg-white/80 border border-slate-300 pl-9 pr-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300 ${(() => { const n = digitsToNumber(extractDigits(form.situation ?? ''), situNeg); return n < 0 ? 'text-rose-600' : n > 0 ? 'text-emerald-600' : 'text-slate-900'; })()}`}
                value={form.situation ?? ''}
                onChange={(e) => {
                  const digits = extractDigits(e.target.value)
                  setForm({ ...form, situation: digits })
                }}
                onBlur={(e) => {
                  const digits = extractDigits(e.target.value)
                  setForm({ ...form, situation: formatFromDigits(digits, situNeg) })
                }}
                onFocus={(e) => {
                  const digits = extractDigits(e.target.value)
                  setForm({ ...form, situation: digits })
                }}
              />
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="h-8 px-3 rounded-md bg-white/60 border border-slate-300 text-[12px] text-slate-800 hover:bg-white">Annuler</button>
          <button type="submit" className="h-8 px-3 rounded-md bg-slate-900/90 text-white text-[12px] hover:bg-slate-900">Enregistrer</button>
        </div>
        </form>
      </MacWindow>
    </>,
    document.body
  )
}

function CategorySelect({ value, onChange, options }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function onDoc(ev: MouseEvent) {
      if (!ref.current) return
      if (!ref.current.contains(ev.target as Node)) setOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="w-full h-8 rounded-md bg-white/80 border border-slate-300 pl-8 pr-6 text-[12px] outline-none focus:ring-2 focus:ring-slate-300 flex items-center justify-between"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 overflow-hidden">
          <span className={`w-2.5 h-2.5 rounded-full ${categoryDotClass(value)}`} />
          <span className="truncate text-slate-800">{value}</span>
        </span>
        <svg className={`pointer-events-none w-3.5 h-3.5 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor"><path d="M6 8l4 4 4-4"/></svg>
      </button>
      {open && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-lg bg-white/95 backdrop-blur-sm border border-slate-200 shadow-lg">
          <ul role="listbox" className="max-h-52 overflow-auto py-1">
            {options.map((c) => (
              <li
                key={c}
                role="option"
                aria-selected={c === value}
                className={`flex items-center gap-2 px-2 py-1.5 cursor-pointer text-[12px] ${c === value ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                onClick={() => {
                  onChange(c)
                  setOpen(false)
                }}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${categoryDotClass(c)}`} />
                <span className="text-slate-800">{c}</span>
                {c === value && (
                  <svg viewBox="0 0 20 20" className="ml-auto w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 10l3 3 7-7" />
                  </svg>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
