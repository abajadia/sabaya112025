import { useNavigate } from 'react-router-dom'
import { useState } from 'react'

type DockItem = {
  id: string
  label: string
  to: string
  src: string
}

type DockProps = {
  onOpenApp?: (id: string) => boolean | void
}

export function Dock({ onOpenApp }: DockProps) {
  const nav = useNavigate()
  const [hovered, setHovered] = useState<number | null>(null)
  const items: DockItem[] = [
    { id: 'apps', label: 'Accueil', to: '/dashboard', src: '/icones/grid.png' },
    { id: 'contacts', label: 'Contacts', to: '/customers', src: '/icones/contacts.png' },
    { id: 'catalog', label: 'Catalogue', to: '/products', src: '/icones/catalogue.png' },
    { id: 'inventory', label: 'Inventaire', to: '/products', src: '/icones/inventaire.png' },
    { id: 'purchases', label: 'Achats', to: '/products', src: '/icones/achats.png' },
    { id: 'invoices', label: 'Factures', to: '/invoices', src: '/icones/factures.png' },
    { id: 'reports', label: 'Rapports', to: '/dashboard', src: '/icones/rapports.png' },
    { id: 'finance', label: 'Finances', to: '/dashboard', src: '/icones/finances.png' },
    { id: 'pos', label: 'Caisse', to: '/dashboard', src: '/icones/caisse.png' },
    { id: 'settings', label: 'Paramètres', to: '/settings', src: '/icones/settings.png' },
  ]

  return (
    <div className="scale-[1.3] origin-bottom">
      <div data-dock-bar className="mx-auto mt-5 w-max rounded-xl border border-white/10 bg-white/10 backdrop-blur-md shadow-xl px-1 py-0.5 flex items-center gap-0.5">
      {items.map((item, idx) => (
        <button
          key={item.id}
          aria-label={item.label}
          aria-describedby={`dock-tip-${idx}`}
          data-dock-id={item.id}
          className={`group relative inline-flex items-center justify-center w-9 h-9 rounded-2xl overflow-visible hover:translate-y-[1px] active:scale-95 transition-transform`}
          onClick={(e) => {
            const handled = onOpenApp?.(item.id)
            if (handled === true) return
            nav(item.to)
          }}
          onMouseEnter={() => setHovered(idx)}
          onMouseLeave={() => setHovered(null)}
        >
          <img
            src={item.src}
            alt={item.label}
            className={`w-full h-full object-cover transform scale-[1.1] group-hover:scale-[1.22] transition-transform duration-150 ease-out will-change-transform ${hovered !== null && hovered !== idx ? 'opacity-35' : 'opacity-100'}`}
          />
          {/* Minimized state indicator */}
          <span className="dock-dot pointer-events-none absolute bottom-[-2px] left-1/2 -translate-x-1/2 w-[3px] h-[3px] rounded-full bg-slate-700 opacity-0 transition-opacity duration-300"></span>
          <span id={`dock-tip-${idx}`} className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 text-[11px] px-2 py-1 rounded-md bg-black/60 text-white whitespace-nowrap opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all backdrop-blur-sm border border-white/10 shadow-lg">
            {item.label}
          </span>
        </button>
      ))}
      </div>
    </div>
  )
}
