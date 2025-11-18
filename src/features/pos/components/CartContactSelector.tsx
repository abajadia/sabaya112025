import type { Contact, ContactCategory } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatPhoneNumber } from '@/shared/utils/phone'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ContactFormWindow,
  buildContactRecord,
  type ContactPayload,
  type ContactFormInitialValues,
} from '@/features/contacts/ContactsWindow'

type Props = {
  selectedContact: Contact | null
  onSelectContact: (contact: Contact | null) => void
  category?: ContactCategory
  required?: boolean
}

export function CartContactSelector({ selectedContact, onSelectContact, category, required }: Props) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const inputId = useId()
  const enforcedInitialValues = useMemo<ContactFormInitialValues | undefined>(
    () => (category ? { categorie: category } : undefined),
    [category]
  )

  useEffect(() => {
    async function fetchContacts() {
      setLoading(true)
      try {
        let query = supabase.from('contacts').select('*').order('full_name')

        if (category) {
          query = query.eq('category', category)
        }

        const { data, error } = await query
        if (error) throw error

        setContacts(data || [])
      } catch (error) {
        console.error('Error fetching contacts:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchContacts()
  }, [category])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!containerRef.current) return
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const filteredContacts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()

    if (!term) {
      return contacts
    }

    return contacts.filter((contact) =>
      contact.full_name.toLowerCase().includes(term) ||
      contact.company?.toLowerCase().includes(term) ||
      contact.phone.includes(term)
    )
  }, [contacts, searchTerm])

  const displayValue = selectedContact ? selectedContact.full_name : searchTerm

  function handleInputChange(value: string) {
    if (selectedContact) {
      onSelectContact(null)
    }
    setSearchTerm(value)
    setOpen(true)
  }

  function handleSelectContact(contact: Contact) {
    onSelectContact(contact)
    setSearchTerm('')
    setOpen(false)
  }

  function handleToggleDropdown() {
    setOpen((prev) => !prev)
  }

  const showDropdown = open
  const localeCompareOptions: Intl.CollatorOptions = useMemo(
    () => ({ sensitivity: 'base', numeric: true }),
    []
  )

  function sortContactsList(list: Contact[]) {
    return [...list].sort((a, b) => a.full_name.localeCompare(b.full_name, 'fr', localeCompareOptions))
  }

  async function handleCreateContact(payload: ContactPayload) {
    const enforcedPayload: ContactPayload = category ? { ...payload, categorie: category } : payload
    const record = buildContactRecord(enforcedPayload)
    const { data, error } = await supabase
      .from('contacts')
      .insert(record)
      .select()
      .maybeSingle()

    if (error) {
      console.error('POS contact creation failed', error)
      throw error
    }

    if (!data) {
      throw new Error('Création du contact impossible')
    }

    const enforcedCategory = enforcedPayload.categorie
    const createdContact: Contact = {
      id: data.id,
      full_name: data.full_name ?? enforcedPayload.nom,
      company: data.company ?? (enforcedPayload.societe || undefined),
      category: data.category ?? enforcedCategory,
      phone: data.phone ?? enforcedPayload.tel,
      email: data.email ?? (enforcedPayload.email || undefined),
      role: data.role ?? (enforcedPayload.fonction || undefined),
      ice: data.ice ?? (enforcedPayload.ice || undefined),
      city: data.city ?? (enforcedPayload.ville || undefined),
      address: data.address ?? (enforcedPayload.adresse || undefined),
      initial_balance_mad: data.initial_balance_mad ?? undefined,
      notes: data.notes ?? undefined,
    }

    if (category && createdContact.category !== category) {
      setShowCreateForm(false)
      return
    }

    setContacts((prev) =>
      sortContactsList(prev.filter((contact) => contact.id !== createdContact.id).concat(createdContact))
    )
    handleSelectContact(createdContact)
    setShowCreateForm(false)
  }

  function openCreateContactModal() {
    setOpen(false)
    setShowCreateForm(true)
  }

  return (
    <div ref={containerRef} className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={inputId} className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
          {required ? <span className="text-rose-500">*</span> : null}
          Client
        </label>
        <button
          type="button"
          onClick={openCreateContactModal}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200/70 bg-white/80 px-2 py-[2px] text-[10px] font-medium text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-800"
        >
          <span className="msr text-[12px] leading-none">add</span>
          Nouveau
        </button>
      </div>
      <div className="relative">
        <div className="flex items-center rounded-lg border border-slate-300/50 bg-white/80 px-2.5 py-1 text-[12px] text-slate-700 shadow-sm focus-within:border-blue-300 focus-within:ring-2 focus-within:ring-blue-200">
          <input
            id={inputId}
            type="search"
            value={displayValue}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="Sélectionner un client..."
            onFocus={() => setOpen(true)}
            className="flex-1 bg-transparent text-[12px] text-slate-700 placeholder:text-slate-400 outline-none"
          />
          {selectedContact ? (
            <button
              type="button"
              onClick={() => onSelectContact(null)}
              className="msr text-[15px] text-slate-400 hover:text-rose-500 transition-colors"
              aria-label="Effacer le client choisi"
            >
              close
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleToggleDropdown}
            className="msr text-[16px] text-slate-400 hover:text-slate-600 transition-colors ml-1"
            aria-label="Ouvrir la sélection de clients"
          >
            expand_more
          </button>
        </div>
        {showDropdown ? (
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-2xl border border-white/65 bg-white/95 p-2 shadow-lg backdrop-blur">
            {loading ? (
              <p className="py-4 text-center text-[11px] text-slate-500">Chargement...</p>
            ) : filteredContacts.length > 0 ? (
              filteredContacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => handleSelectContact(contact)}
                  className="w-full rounded-xl border border-transparent bg-white/70 px-3 py-2 text-left text-[12px] transition hover:border-blue-200 hover:bg-white"
                >
                  <p className="font-medium text-slate-800">{contact.full_name}</p>
                  {contact.company ? (
                    <p className="text-[10px] text-slate-500">{contact.company}</p>
                  ) : null}
                  <p className="text-[10px] text-slate-500">{formatPhoneNumber(contact.phone)}</p>
                </button>
              ))
            ) : (
              <p className="py-4 text-center text-[11px] text-slate-500">Aucun contact trouvé</p>
            )}
            <div className="mt-2 border-t border-slate-200/70 pt-2">
              <button
                type="button"
                onClick={openCreateContactModal}
                className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-[11px] font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-800"
              >
                <span className="msr text-[14px] leading-none">person_add</span>
                Nouveau contact
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {showCreateForm ? (
        <ContactFormWindow
          title="Nouveau contact"
          onCancel={() => setShowCreateForm(false)}
          onSubmit={handleCreateContact}
          lockedCategory={category}
          initial={enforcedInitialValues}
        />
      ) : null}
    </div>
  )
}
