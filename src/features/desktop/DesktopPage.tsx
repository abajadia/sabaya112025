import { Dock } from '@/shared/components/dock/Dock'
import { SearchBar } from '@/shared/components/SearchBar'
import { useCallback, useState } from 'react'
import { ContactsWindow } from '@/features/contacts/ContactsWindow'

const demoWallpaper = 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?q=80&w=2069&auto=format&fit=crop'

export function DesktopPage() {
  const [contactsOpen, setContactsOpen] = useState(false)

  const handleOpenApp = useCallback((id: string) => {
    if (id === 'contacts') {
      setContactsOpen(true)
      return true
    }
    return false
  }, [])

  return (
    <div
      className="min-h-screen relative text-white"
      style={{
        backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.25)), url(${demoWallpaper})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Windows layer */}
      <ContactsWindow open={contactsOpen} onClose={() => setContactsOpen(false)} />

      {/* Dock */}
      <div className="pt-8 text-center pointer-events-none">
        <div className="inline-block pointer-events-auto">
          <Dock onOpenApp={handleOpenApp} />
        </div>
      </div>

      {/* Search bar anchored bottom */}
      <SearchBar />
    </div>
  )
}
