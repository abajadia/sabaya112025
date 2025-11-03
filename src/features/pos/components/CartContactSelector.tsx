import type { Contact, ContactCategory } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatPhoneNumber } from '@/shared/utils/phone'
import { useEffect, useMemo, useRef, useState } from 'react'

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

  const showDropdown = open && (loading || filteredContacts.length > 0)

  return (
    <div ref={containerRef} className="space-y-1.5">
      <label className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
        {required ? <span className="text-rose-500">*</span> : null}
        Client
      </label>
      <div className="relative">
        <div className="flex items-center rounded-lg border border-slate-300/50 bg-white/80 px-2.5 py-1 text-[12px] text-slate-700 shadow-sm focus-within:border-blue-300 focus-within:ring-2 focus-within:ring-blue-200">
          <input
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
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-2xl border border-white/65 bg-white/95 p-2 shadow-lg backdrop-blur">
            {loading ? (
              <p className="py-4 text-center text-[11px] text-slate-500">Chargement...</p>
            ) : (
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
            )}
            {!loading && filteredContacts.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-500">
                Aucun contact trouvé
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
