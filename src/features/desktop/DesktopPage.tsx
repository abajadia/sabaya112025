import { Dock } from '@/shared/components/dock/Dock'
import { setDockMinimized, setDockOpen } from '@/shared/dock/dockState'
import { SearchBar } from '@/shared/components/SearchBar'
import { useCallback, useState } from 'react'
import { ContactsWindow } from '@/features/contacts/ContactsWindow'
import { CatalogWindow } from '@/features/catalog/CatalogWindow'
import { SettingsWindow } from '@/features/settings/SettingsWindow'
import { InventoryWindow } from '@/features/inventory/InventoryWindow'
import { PosWindow } from '@/features/pos/PosWindow'
import { PurchasesWindow } from '@/features/purchases/PurchasesWindow'
import { InvoicesWindow } from '@/features/invoices/InvoicesWindow'
import { useSettings, DEFAULT_WALLPAPER } from '@/shared/state/settings'
import { CopilotWindow } from '@/features/copilot/CopilotWindow'
import { DashboardWindow } from '@/features/dashboard/DashboardWindow'
import { ReportsWindow } from '@/features/reports/ReportsWindow'

const demoWallpaper = DEFAULT_WALLPAPER

export function DesktopPage() {
  const { wallpaper } = useSettings()
  const [contactsOpen, setContactsOpen] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [contactsSignal, setContactsSignal] = useState(0)

  const [dashboardOpen, setDashboardOpen] = useState(false)
  const [dashboardSignal, setDashboardSignal] = useState(0)

  const [catalogSignal, setCatalogSignal] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSignal, setSettingsSignal] = useState(0)
  const [inventoryOpen, setInventoryOpen] = useState(false)
  const [inventorySignal, setInventorySignal] = useState(0)
  const [purchasesOpen, setPurchasesOpen] = useState(false)
  const [purchasesSignal, setPurchasesSignal] = useState(0)
  const [invoicesOpen, setInvoicesOpen] = useState(false)
  const [invoicesSignal, setInvoicesSignal] = useState(0)
  const [posOpen, setPosOpen] = useState(false)
  const [posSignal, setPosSignal] = useState(0)
  const [copilotOpen, setCopilotOpen] = useState(false)
  const [copilotSignal, setCopilotSignal] = useState(0)
  const [copilotInitialQuestion, setCopilotInitialQuestion] = useState<string | null>(null)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [reportsSignal, setReportsSignal] = useState(0)

  const minimizeAllExceptCopilot = useCallback(() => {
    if (contactsOpen) {
      setContactsOpen(false)
      setDockOpen('contacts', false)
      setDockMinimized('contacts', true)
    }
    if (dashboardOpen) {
      setDashboardOpen(false)
      setDockOpen('apps', false)
      setDockMinimized('apps', true)
    }
    if (catalogOpen) {
      setCatalogOpen(false)
      setDockOpen('catalog', false)
      setDockMinimized('catalog', true)
    }
    if (settingsOpen) {
      setSettingsOpen(false)
      setDockOpen('settings', false)
      setDockMinimized('settings', true)
    }
    if (inventoryOpen) {
      setInventoryOpen(false)
      setDockOpen('inventory', false)
      setDockMinimized('inventory', true)
    }
    if (purchasesOpen) {
      setPurchasesOpen(false)
      setDockOpen('purchases', false)
      setDockMinimized('purchases', true)
    }
    if (invoicesOpen) {
      setInvoicesOpen(false)
      setDockOpen('invoices', false)
      setDockMinimized('invoices', true)
    }
    if (posOpen) {
      setPosOpen(false)
      setDockOpen('pos', false)
      setDockMinimized('pos', true)
    }
    if (reportsOpen) {
      setReportsOpen(false)
      setDockOpen('reports', false)
      setDockMinimized('reports', true)
    }
  }, [catalogOpen, contactsOpen, dashboardOpen, inventoryOpen, invoicesOpen, posOpen, purchasesOpen, reportsOpen, settingsOpen])

  const launchCopilot = useCallback((question?: string | null) => {
    minimizeAllExceptCopilot()
    setCopilotInitialQuestion(question ?? null)
    setCopilotOpen(true)
    setCopilotSignal((n) => n + 1)
    setDockMinimized('copilot', false)
    setDockOpen('copilot', true)
  }, [minimizeAllExceptCopilot])

  const handleSubmitCopilot = useCallback(
    (question: string) => {
      launchCopilot(question)
    },
    [launchCopilot]
  )

  const handleOpenCopilotWindow = useCallback(() => {
    launchCopilot()
  }, [launchCopilot])

  const handleOpenApp = useCallback((id: string) => {
    const minimizeImmediate = (
      target: 'apps' | 'contacts' | 'catalog' | 'settings' | 'inventory' | 'purchases' | 'invoices' | 'pos' | 'copilot' | 'reports'
    ) => {
      // Minimize only if the app is currently open; otherwise, leave
      // its minimized state untouched so dots can accumulate.
      if (target === 'contacts') {
        if (contactsOpen) {
          setContactsOpen(false)
          setDockOpen('contacts', false)
          setDockMinimized('contacts', true)
        }
      } else if (target === 'apps') {
        if (dashboardOpen) {
          setDashboardOpen(false)
          setDockOpen('apps', false)
          setDockMinimized('apps', true)
        }
      } else if (target === 'catalog') {
        if (catalogOpen) {
          setCatalogOpen(false)
          setDockOpen('catalog', false)
          setDockMinimized('catalog', true)
        }
      } else if (target === 'settings') {
        if (settingsOpen) {
          setSettingsOpen(false)
          setDockOpen('settings', false)
          setDockMinimized('settings', true)
        }
      } else if (target === 'inventory') {
        if (inventoryOpen) {
          setInventoryOpen(false)
          setDockOpen('inventory', false)
          setDockMinimized('inventory', true)
        }
      } else if (target === 'purchases') {
        if (purchasesOpen) {
          setPurchasesOpen(false)
          setDockOpen('purchases', false)
          setDockMinimized('purchases', true)
        }
      } else if (target === 'invoices') {
        if (invoicesOpen) {
          setInvoicesOpen(false)
          setDockOpen('invoices', false)
          setDockMinimized('invoices', true)
        }
      } else if (target === 'pos') {
        if (posOpen) {
          setPosOpen(false)
          setDockOpen('pos', false)
          setDockMinimized('pos', true)
        }
      } else if (target === 'copilot') {
        if (copilotOpen) {
          setCopilotOpen(false)
          setDockOpen('copilot', false)
          setDockMinimized('copilot', true)
        }
      } else if (target === 'reports') {
        if (reportsOpen) {
          setReportsOpen(false)
          setDockOpen('reports', false)
          setDockMinimized('reports', true)
        }
      }
    }

    if (id === 'contacts') {
      minimizeImmediate('apps')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'catalog') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'settings') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'inventory') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'purchases') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'invoices') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'pos') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'apps') {
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
      minimizeImmediate('reports')
    } else if (id === 'reports') {
      minimizeImmediate('apps')
      minimizeImmediate('contacts')
      minimizeImmediate('catalog')
      minimizeImmediate('settings')
      minimizeImmediate('inventory')
      minimizeImmediate('purchases')
      minimizeImmediate('invoices')
      minimizeImmediate('pos')
      minimizeImmediate('copilot')
    }

    if (id === 'contacts') {
      setContactsOpen(true)
      setContactsSignal((n) => n + 1)
      setDockMinimized('contacts', false)
      setDockOpen('contacts', true)
      return true
    } else if (id === 'apps') {
      setDashboardOpen(true)
      setDashboardSignal((n) => n + 1)
      setDockMinimized('apps', false)
      setDockOpen('apps', true)
      return true
    } else if (id === 'catalog') {
      setCatalogOpen(true)
      setCatalogSignal((n) => n + 1)
      setDockMinimized('catalog', false)
      setDockOpen('catalog', true)
      return true
    } else if (id === 'inventory') {
      setInventoryOpen(true)
      setInventorySignal((n) => n + 1)
      setDockMinimized('inventory', false)
      setDockOpen('inventory', true)
      return true
    } else if (id === 'purchases') {
      setPurchasesOpen(true)
      setPurchasesSignal((n) => n + 1)
      setDockMinimized('purchases', false)
      setDockOpen('purchases', true)
      return true
    } else if (id === 'invoices') {
      setInvoicesOpen(true)
      setInvoicesSignal((n) => n + 1)
      setDockMinimized('invoices', false)
      setDockOpen('invoices', true)
      return true
    } else if (id === 'settings') {
      setSettingsOpen(true)
      setSettingsSignal((n) => n + 1)
      setDockMinimized('settings', false)
      setDockOpen('settings', true)
      return true
    } else if (id === 'pos') {
      setPosOpen(true)
      setPosSignal((n) => n + 1)
      setDockMinimized('pos', false)
      setDockOpen('pos', true)
      return true
    } else if (id === 'reports') {
      setReportsOpen(true)
      setReportsSignal((n) => n + 1)
      setDockMinimized('reports', false)
      setDockOpen('reports', true)
      return true
    } else if (id === 'copilot') {
      launchCopilot()
      return true
    }
    return false
  }, [
    contactsOpen,
    catalogOpen,
    dashboardOpen,
    settingsOpen,
    inventoryOpen,
    purchasesOpen,
    invoicesOpen,
    posOpen,
    reportsOpen,
    copilotOpen,
    launchCopilot,
  ])

  return (
    <div
      className="min-h-screen relative text-white"
      style={{
        backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.15), rgba(0,0,0,0.25)), url(${wallpaper || demoWallpaper})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Windows layer */}
      <ContactsWindow open={contactsOpen} openSignal={contactsSignal} onClose={() => {
        setContactsOpen(false)
        setDockMinimized('contacts', false)
        setDockOpen('contacts', false)
      }} />
      <CatalogWindow open={catalogOpen} openSignal={catalogSignal} onClose={() => {
        setCatalogOpen(false)
        setDockMinimized('catalog', false)
        setDockOpen('catalog', false)
      }} />
      <InventoryWindow open={inventoryOpen} openSignal={inventorySignal} onClose={() => {
        setInventoryOpen(false)
        setDockMinimized('inventory', false)
        setDockOpen('inventory', false)
      }} />
      <PurchasesWindow open={purchasesOpen} openSignal={purchasesSignal} onClose={() => {
        setPurchasesOpen(false)
        setDockMinimized('purchases', false)
      setDockOpen('purchases', false)
    }} />
      <InvoicesWindow open={invoicesOpen} openSignal={invoicesSignal} onClose={() => {
        setInvoicesOpen(false)
        setDockMinimized('invoices', false)
        setDockOpen('invoices', false)
      }} />
      <PosWindow open={posOpen} openSignal={posSignal} onClose={() => {
        setPosOpen(false)
        setDockMinimized('pos', false)
        setDockOpen('pos', false)
      }} />
      <SettingsWindow open={settingsOpen} openSignal={settingsSignal} onClose={() => {
        setSettingsOpen(false)
        setDockMinimized('settings', false)
        setDockOpen('settings', false)
      }} />
      <DashboardWindow
        open={dashboardOpen}
        openSignal={dashboardSignal}
        onClose={() => {
          setDashboardOpen(false)
          setDockMinimized('apps', false)
          setDockOpen('apps', false)
        }}
      />
      <ReportsWindow
        open={reportsOpen}
        openSignal={reportsSignal}
        onClose={() => {
          setReportsOpen(false)
          setDockMinimized('reports', false)
          setDockOpen('reports', false)
        }}
      />
      <CopilotWindow
        open={copilotOpen}
        openSignal={copilotSignal}
        initialQuestion={copilotInitialQuestion}
        onClose={() => {
          setCopilotOpen(false)
          setDockMinimized('copilot', false)
          setDockOpen('copilot', false)
          setCopilotInitialQuestion(null)
        }}
      />
      {/* Dock */}
      <div className="pt-8 text-center pointer-events-none">
        <div className="inline-block pointer-events-auto">
          <Dock onOpenApp={handleOpenApp} />
        </div>
      </div>

      {/* Search bar anchored bottom */}
      <SearchBar onSubmitQuestion={handleSubmitCopilot} onOpenWindow={handleOpenCopilotWindow} />
    </div>
  )
}
