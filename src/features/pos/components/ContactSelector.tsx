import type { Contact, ContactCategory } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatPhoneNumber } from '@/shared/utils/phone'
import { useEffect, useState } from 'react'

type Props = {
  category?: ContactCategory
  selectedContactId?: string
  onSelectContact: (contact: Contact | null) => void
  required?: boolean
}

export function ContactSelector({ category, selectedContactId, onSelectContact, required }: Props) {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')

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

  const filteredContacts = contacts.filter((contact) => {
    const term = searchTerm.toLowerCase()
    return (
      contact.full_name.toLowerCase().includes(term) ||
      contact.company?.toLowerCase().includes(term) ||
      contact.phone.includes(term)
    )
  })

  const selectedContact = contacts.find((c) => c.id === selectedContactId)

  return (
    <div className="space-y-2">
      <label className="text-[11px] font-medium text-slate-700">
        {required && <span className="text-rose-500">* </span>}
        Client / Contact
      </label>

      {selectedContact ? (
        <div className="rounded-2xl border border-white/60 bg-white/80 p-3 shadow-sm backdrop-blur flex items-center justify-between">
          <div>
            <p className="text-[13px] font-medium text-slate-800">{selectedContact.full_name}</p>
            {selectedContact.company && (
              <p className="text-[11px] text-slate-500">{selectedContact.company}</p>
            )}
            <p className="text-[11px] text-slate-500">
              {formatPhoneNumber(selectedContact.phone)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectContact(null)}
            className="text-[12px] text-slate-400 hover:text-rose-500 transition-colors"
          >
            Changer
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <input
            type="search"
            placeholder="Rechercher un contact..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 w-full rounded-2xl border border-slate-200 bg-white/70 px-4 text-[12px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
          />

          {loading ? (
            <p className="text-[11px] text-slate-500 text-center py-2">Chargement...</p>
          ) : (
            <div className="max-h-[200px] overflow-y-auto rounded-2xl border border-white/60 bg-white/40 p-2 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
              {filteredContacts.length === 0 ? (
                <p className="text-[11px] text-slate-500 text-center py-4">Aucun contact trouvé</p>
              ) : (
                filteredContacts.map((contact) => (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => {
                      onSelectContact(contact)
                      setSearchTerm('')
                    }}
                    className="w-full h-full text-left rounded-xl border border-transparent bg-white/60 p-2 text-[12px] hover:border-blue-200 hover:bg-white/80 transition-colors"
                  >
                    <p className="font-medium text-slate-800">{contact.full_name}</p>
                    {contact.company && <p className="text-[10px] text-slate-500">{contact.company}</p>}
                    <p className="text-[10px] text-slate-500">{formatPhoneNumber(contact.phone)}</p>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
