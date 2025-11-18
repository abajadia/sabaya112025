import { useEffect, useMemo, useRef, useState } from 'react'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { useWallpaperTone } from '@/shared/hooks/useWallpaperTone'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import type {
  DepotId,
  CashRegister as CashRegisterType,
  CartLine,
  Product,
  Contact,
  PaymentMethod,
  SaleWithLines,
} from '@/shared/pos/types'
import { POS_DEPOTS } from '@/shared/pos/posConfig'
import { usePosContext } from '@/shared/pos/usePosContext'
import { SabayaPOS } from './components/SabayaPOS'
import { CharifaBeautyPOS } from './components/CharifaBeautyPOS'
import { ConsignationPOS } from './components/ConsignationPOS'
import { ShopifyPOS } from './components/ShopifyPOS'
import { CashRegister } from './components/CashRegister'
import { CashMovements } from './components/CashMovements'
import { CashReport } from './components/CashReport'
import { Cart } from './components/Cart'
import { coerceNumeric, formatFr } from '@/shared/utils/number'
import { formatPhoneNumber } from '@/shared/utils/phone'
import { supabase } from '@/shared/supabase/client'
import { computeCartTotals, clampPercentage } from '@/shared/pos/cartTotals'
import { getSalesWithLines, normalizeSaleLineItems } from '@/shared/api/pos'

const KPI_THEME_BASE = {
  value: 'text-slate-600/80',
  cardBorder: 'from-slate-200/60 via-white to-slate-100/40',
  cardGradient: 'from-white/98 via-slate-50/65 to-white/94',
  iconRing: 'ring-1 ring-slate-200/80 text-slate-600 shadow-[0_12px_30px_rgba(148,163,184,0.15)]',
  iconGradient: 'from-slate-200/90 via-slate-100/80 to-white/95',
  accentLight: 'bg-slate-200/40',
} as const

const KPI_THEME_STYLES = {
  emerald: KPI_THEME_BASE,
  sky: KPI_THEME_BASE,
  indigo: KPI_THEME_BASE,
} as const

type KpiThemeKey = keyof typeof KPI_THEME_STYLES

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  card: 'Carte bancaire',
  transfer: 'Virement',
  check: 'Chèque',
  credit: 'Crédit',
}

const PAYMENT_ICONS: Record<PaymentMethod, string> = {
  cash: 'payments',
  card: 'credit_card',
  transfer: 'sync_alt',
  check: 'receipt_long',
  credit: 'account_balance',
}

const TRANSACTION_TABLE_HEADER_CELL =
  'pt-0 pb-1 leading-[12px] align-middle text-center font-semibold text-slate-600 tracking-[0.04em] text-[11px]'

const SHOPIFY_TETOUAN_HISTORY_START = new Date(Date.UTC(2025, 10, 10, 12, 0, 0)).toISOString()
const SHOPIFY_HISTORY_CHUNK_SIZE = 500

function formatDateTime(isoString?: string | null) {
  if (!isoString) return 'Non renseigné'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type Tab = 'pos' | 'transactions' | 'cash'

type ConsignationStockSummaryRow = {
  id: string
  name: string
  image?: string
  price?: number
  quantity: number
  lastInventoryAt?: string | null
}

type ConsignationStockSummary = {
  partner: Contact
  totals: { quantity: number; references: number }
  rows: ConsignationStockSummaryRow[]
}

export function PosWindow({ open, openSignal = 0, onClose }: Props) {
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)
  const [selectedDepot, setSelectedDepot] = useState<DepotId>('sabaya')
  const [activeTab, setActiveTab] = useState<Tab>('pos')
  const [productSearchTerm, setProductSearchTerm] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [cashRegister, setCashRegister] = useState<CashRegisterType | null>(null)
  const isShopifyDepot = selectedDepot === 'shopifyCasa' || selectedDepot === 'shopifyTetouan'
  const primaryTabLabel = isShopifyDepot ? 'Rapport' : 'Point de Vente'

  // Cart state (shared across depot POSes)
  const [cart, setCart] = useState<CartLine[]>([])
  const [discountPct, setDiscountPct] = useState(0)
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)
  const [consignationStockSummary, setConsignationStockSummary] =
    useState<ConsignationStockSummary | null>(null)
  const [stockRefreshKey, setStockRefreshKey] = useState(0)
  if (typeof window !== 'undefined') {
    ;(window as any).__stockRefreshKey = stockRefreshKey
  }

  const sidebarRef = useRef<HTMLElement | null>(null)
  const [sidebarRect, setSidebarRect] = useState<DOMRect | null>(null)
  const wallpaperTone = useWallpaperTone({ sampleRect: sidebarRect })
  const inactiveDepotClasses =
    wallpaperTone === 'dark' ? 'text-white hover:bg-white/20' : 'text-slate-500 hover:bg-white/25'

  const posContext = usePosContext(selectedDepot)
  const mainScrollbar = useMacScrollbar({
    dependencies: [
      open,
      selectedDepot,
      activeTab,
      cart,
      discountPct,
      notes,
      productSearchTerm,
      paymentMethod,
      selectedContact?.id,
      cashRegister,
    ],
  })

  // Stats
  const [stats, setStats] = useState({
    todaySales: 0,
    todayTransactions: 0,
    cashBalance: 0,
  })
  const [transactions, setTransactions] = useState<SaleWithLines[]>([])
  const [transactionsLoading, setTransactionsLoading] = useState(false)
  const [transactionsError, setTransactionsError] = useState<string | null>(null)
  const [transactionSearchTerm, setTransactionSearchTerm] = useState('')
  const [transactionPage, setTransactionPage] = useState(1)
  const [transactionsPerPage, setTransactionsPerPage] = useState<10 | 50 | 100>(10)

  const filteredTransactions = useMemo(() => {
    const query = transactionSearchTerm.trim().toLowerCase()
    if (!query) return transactions

    return transactions.filter((sale) => {
      const values: string[] = []
      if (sale.sale_number) values.push(sale.sale_number)
      if (sale.contact?.full_name) values.push(sale.contact.full_name)
      if (sale.contact?.company) values.push(sale.contact.company)
      if (sale.contact?.phone) values.push(sale.contact.phone)
      if (sale.created_by) values.push(sale.created_by)
      if (sale.payment_method) {
        const paymentLabel = PAYMENT_LABELS[sale.payment_method] ?? sale.payment_method
        values.push(paymentLabel)
      }
      if (typeof sale.total_amount === 'number') values.push(sale.total_amount.toLocaleString('fr-FR'))
      if (sale.id) values.push(String(sale.id))

      sale.lines?.forEach((line) => {
        if (line.product_name) values.push(line.product_name)
        if (typeof line.quantity === 'number') values.push(String(line.quantity))
      })

      return values.some((value) => value.toLowerCase().includes(query))
    })
  }, [transactions, transactionSearchTerm])

  const totalTransactions = filteredTransactions.length
  const totalTransactionPages = totalTransactions === 0 ? 1 : Math.ceil(totalTransactions / transactionsPerPage)

  const paginatedTransactions = useMemo(() => {
    const start = (transactionPage - 1) * transactionsPerPage
    return filteredTransactions.slice(start, start + transactionsPerPage)
  }, [filteredTransactions, transactionPage, transactionsPerPage])

  useEffect(() => {
    if (open) {
      setMinimized(false)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      setRestoreKey((k) => k + 1)
      setMinimized(false)
    }
  }, [openSignal, open])

  useEffect(() => {
    if (open && selectedDepot) {
      fetchStats()
    }
  }, [open, selectedDepot, activeTab])

  useEffect(() => {
    if (selectedDepot !== 'consignations') {
      setConsignationStockSummary(null)
    }
  }, [selectedDepot])

  useEffect(() => {
    setTransactionPage(1)
  }, [transactionSearchTerm, transactionsPerPage, transactions, selectedDepot])

  useEffect(() => {
    setTransactionPage((prev) => Math.min(prev, totalTransactionPages))
  }, [totalTransactionPages])

  // Reset cart when changing depot or closing
  useEffect(() => {
    if (!open) {
      setCart([])
      setDiscountPct(0)
      setNotes('')
      setSelectedContact(null)
      setPaymentMethod('cash')
      setProductSearchTerm('')
    }
  }, [open])

  useEffect(() => {
    setCart([])
    setDiscountPct(0)
    setNotes('')
    setSelectedContact(null)
    setPaymentMethod(posContext.paymentMethods[0] || 'cash')
    setProductSearchTerm('')
  }, [selectedDepot, posContext.paymentMethods])

  async function fetchStats() {
    try {
      const today = new Date()
      today.setHours(0, 0, 0, 0)

      // Get today's sales for this depot
      const { data: sales, error: salesError } = await supabase
        .from('sales')
        .select('total_amount')
        .eq('depot_id', selectedDepot)
        .gte('sale_date', today.toISOString())

      if (salesError) throw salesError

      const todaySales = sales?.reduce((sum, s) => sum + (s.total_amount || 0), 0) || 0
      const todayTransactions = sales?.length || 0

      // Get cash balance if depot has cash register
      let cashBalance = 0
      if (posContext.hasCashRegister && cashRegister) {
        cashBalance = cashRegister.opening_balance || 0

        const { data: movements } = await supabase
          .from('cash_movements')
          .select('type, amount')
          .eq('cash_register_id', cashRegister.id)

        if (movements) {
          const totalIn = movements
            .filter((m) => m.type === 'in' || m.type === 'sale')
            .reduce((sum, m) => sum + (m.amount || 0), 0)
          const totalOut = movements
            .filter((m) => m.type === 'out')
            .reduce((sum, m) => sum + (m.amount || 0), 0)
          cashBalance = cashBalance + totalIn - totalOut
        }
      }

      setStats({ todaySales, todayTransactions, cashBalance })
    } catch (error) {
      console.error('Error fetching stats:', error)
    }
  }

  async function fetchTransactions() {
    const isShopifyDepot = selectedDepot === 'shopifyCasa' || selectedDepot === 'shopifyTetouan'
    setTransactionsLoading(true)
    setTransactionsError(null)
    try {
      const fetchFullTetouanHistory = selectedDepot === 'shopifyTetouan'
      let salesData: any[] = []
      let normalized: SaleWithLines[] = []

      if (fetchFullTetouanHistory) {
        const allRows: any[] = []
        let offset = 0
        while (true) {
          const { data, error } = await supabase
            .from('sales')
            .select('*')
            .in('depot_id', ['shopifyCasa', 'shopifyTetouan'])
            .gte('sale_date', SHOPIFY_TETOUAN_HISTORY_START)
            .order('sale_date', { ascending: false })
            .range(offset, offset + SHOPIFY_HISTORY_CHUNK_SIZE - 1)

          if (error) throw error
          if (!data || data.length === 0) break
          allRows.push(...data)
          if (data.length < SHOPIFY_HISTORY_CHUNK_SIZE) break
          offset += SHOPIFY_HISTORY_CHUNK_SIZE
        }

        salesData = allRows
      } else {
        let salesQuery = supabase
          .from('sales')
          .select('*')
          .order('sale_date', { ascending: false })

        if (isShopifyDepot) {
          salesQuery = salesQuery.in('depot_id', ['shopifyCasa', 'shopifyTetouan']).limit(100)
        } else {
          salesQuery = salesQuery.eq('depot_id', selectedDepot).limit(50)
        }

        const { data, error } = await salesQuery
        if (error) throw error
        salesData = data ?? []
      }

      if (fetchFullTetouanHistory) {
        if (!salesData || salesData.length === 0) {
          setTransactions([])
          return
        }

        const saleIds = salesData.map((sale) => sale.id)
        let shippingFeeBySale: Record<string, number | null> = {}

        if (saleIds.length > 0) {
          const { data: shipmentsData, error: shipmentsError } = await supabase
            .from('shopify_shipments')
            .select('sale_id, shipping_fee')
            .in('sale_id', saleIds)

          if (shipmentsError) throw shipmentsError

          if (shipmentsData) {
            shippingFeeBySale = shipmentsData.reduce<Record<string, number | null>>((acc, shipment) => {
              acc[shipment.sale_id] = coerceNumeric(shipment.shipping_fee)
              return acc
            }, {})
          }
        }

        const contactIds = Array.from(
          new Set(salesData.map((sale) => sale.contact_id).filter((id): id is string => Boolean(id)))
        )

        let contactsById: Record<string, Contact> = {}

        if (contactIds.length > 0) {
          const { data: contactsData, error: contactsError } = await supabase
            .from('contacts')
            .select('*')
            .in('id', contactIds)

          if (contactsError) throw contactsError

          if (contactsData) {
            contactsById = contactsData.reduce<Record<string, Contact>>((acc, contact) => {
              acc[contact.id] = contact as Contact
              return acc
            }, {})
          }
        }

        normalized = salesData.map((sale) => ({
          ...sale,
          lines: normalizeSaleLineItems(sale.line_items, sale.id),
          contact: sale.contact_id ? contactsById[sale.contact_id] : undefined,
          shipping_fee: shippingFeeBySale[sale.id] ?? null,
        }))
      } else {
        const depotIds = (isShopifyDepot ? ['shopifyCasa', 'shopifyTetouan'] : [selectedDepot]) as DepotId[]
        normalized = await getSalesWithLines({ depotIds, limit: isShopifyDepot ? 100 : 50 })
        if (normalized.length === 0) {
          setTransactions([])
          return
        }
      }

      const filteredByDepot = normalized.filter((sale) => {
        if (!isShopifyDepot) {
          return sale.depot_id === selectedDepot
        }
        const fee = sale.shipping_fee
        if (fee === null || fee === undefined || Number.isNaN(fee)) {
          return sale.depot_id === selectedDepot
        }
        const cents = Math.round(fee * 100)
        const isRounded = cents % 100 === 0
        return selectedDepot === 'shopifyCasa' ? isRounded : !isRounded
      })

      setTransactions(filteredByDepot)
    } catch (error) {
      console.error('Error fetching transactions:', error)
      setTransactionsError("Impossible de récupérer les transactions pour le moment.")
    } finally {
      setTransactionsLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    if (activeTab !== 'transactions') return
    fetchTransactions()
  }, [open, activeTab, selectedDepot])

  // Cart handlers
  function handleAddToCart(product: Product, quantity: number) {
    setCart((prev) => {
      const existing = prev.find((line) => line.product.id === product.id)
      if (existing) {
        return prev.map((line) =>
          line.product.id === product.id ? { ...line, quantity: line.quantity + quantity } : line
        )
      }
      return [...prev, { product, quantity }]
    })
  }

  function handleUpdateQuantity(productId: string, quantity: number) {
    setCart((prev) =>
      prev.map((line) => {
        if (line.product.id !== productId) return line
        const parsedQuantity = Number.isFinite(quantity) ? quantity : line.quantity
        const nextQuantity = Math.max(1, Math.round(parsedQuantity || 1))
        return { ...line, quantity: nextQuantity }
      })
    )
  }

  function handleRemoveLine(productId: string) {
    setCart((prev) => prev.filter((line) => line.product.id !== productId))
  }

  function handleClearCart() {
    setCart([])
    setDiscountPct(0)
    setNotes('')
  }

  function handleSetLineDiscount(productId: string, discountPct: number | null) {
    setCart((prev) =>
      prev.map((line) => {
        if (line.product.id !== productId) return line
        const nextPct = discountPct && discountPct > 0 ? clampPercentage(discountPct) : undefined
        return { ...line, lineDiscountPct: nextPct }
      })
    )
  }

  async function handleCheckout() {
    if (posContext.requiresContact && !selectedContact) {
      alert('Veuillez sélectionner un client')
      return
    }

    if (cart.length === 0) {
      alert('Le panier est vide')
      return
    }

    try {
      const totals = computeCartTotals({
        cart,
        contact: selectedContact,
        depotId: selectedDepot,
        manualDiscountPct: discountPct,
      })
      const { subtotal, totalDiscountAmount, total } = totals

      const now = new Date().toISOString()
      const createLineId = () =>
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`

      const lineItems = cart.map((line) => ({
        id: createLineId(),
        product_id: line.product.isPack ? null : line.product.id,
        pack_id: line.product.isPack ? line.product.id : null,
        product_name: line.product.name,
        quantity: line.quantity,
        unit_price: line.product.price || 0,
        total_price: (line.product.price || 0) * line.quantity,
        created_at: now,
      }))

      const { data: sale, error: saleError } = await supabase
        .from('sales')
        .insert({
          depot_id: selectedDepot,
          contact_id: selectedContact?.id || null,
          subtotal_amount: subtotal,
          discount_amount: totalDiscountAmount,
          total_amount: total,
          payment_method: paymentMethod,
          notes: notes || null,
          sale_date: now,
          line_items: lineItems,
        })
        .select()
        .single()

      if (saleError) throw saleError

      setStockRefreshKey((key) => key + 1)

      const saleReference = sale.sale_number?.trim()
        ? sale.sale_number
        : String(sale.id || '').slice(0, 8).toUpperCase()

      alert(`Vente ${saleReference} enregistrée avec succès!`)
      handleClearCart()
      setSelectedContact(null)
      fetchStats()
      await fetchTransactions()
    } catch (error) {
      console.error('Error creating sale:', error)
      alert('Erreur lors de l\'enregistrement de la vente')
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!open || isFullscreen) {
      setSidebarRect(null)
      return
    }

    const node = sidebarRef.current
    if (!node) {
      setSidebarRect(null)
      return
    }

    const updateRect = () => {
      const current = sidebarRef.current
      if (!current) return
      const rect = current.getBoundingClientRect()
      setSidebarRect((prev) => {
        if (
          prev &&
          prev.left === rect.left &&
          prev.top === rect.top &&
          prev.width === rect.width &&
          prev.height === rect.height
        ) {
          return prev
        }
        return rect
      })
    }

    updateRect()

    let frame: number | null = null
    const handleScroll = () => {
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        updateRect()
      })
    }

    window.addEventListener('resize', updateRect)
    window.addEventListener('scroll', handleScroll, true)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateRect)
      resizeObserver.observe(node)
    }

    return () => {
      window.removeEventListener('resize', updateRect)
      window.removeEventListener('scroll', handleScroll, true)
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
      }
      resizeObserver?.disconnect()
    }
  }, [open, isFullscreen, restoreKey])


  if (!open || minimized) return null

  const averageTicketValue =
    stats.todayTransactions > 0
      ? formatFr(stats.todaySales / stats.todayTransactions, 2) + ' DH'
      : '—'

  const depotStats: Array<{
    id: string
    label: string
    value: string
    theme: KpiThemeKey
    icon: string
  }> = posContext.hasCashRegister
    ? [
        {
          id: 'cash-balance',
          label: 'Solde Caisse',
          value: formatFr(stats.cashBalance, 2) + ' DH',
          theme: 'emerald',
          icon: 'account_balance_wallet',
        },
        {
          id: 'today-sales',
          label: 'Ventes du Jour',
          value: formatFr(stats.todaySales, 2) + ' DH',
          theme: 'sky',
          icon: 'trending_up',
        },
        {
          id: 'transactions',
          label: 'Transactions',
          value: String(stats.todayTransactions),
          theme: 'indigo',
          icon: 'compare_arrows',
        },
      ]
    : [
        {
          id: 'today-sales',
          label: 'Ventes du Jour',
          value: formatFr(stats.todaySales, 2) + ' DH',
          theme: 'emerald',
          icon: 'payments',
        },
        {
          id: 'average-ticket',
          label: 'Ticket Moyen',
          value: averageTicketValue,
          theme: 'sky',
          icon: 'sell',
        },
        {
          id: 'transactions',
          label: 'Transactions',
          value: String(stats.todayTransactions),
          theme: 'indigo',
          icon: 'compare_arrows',
        },
      ]

  function renderPOSContent() {
    switch (selectedDepot) {
      case 'sabaya':
        return (
          <SabayaPOS
            key={`sabaya-${stockRefreshKey}`}
            selectedContact={selectedContact}
            onSelectContact={setSelectedContact}
            onAddToCart={handleAddToCart}
            searchTerm={productSearchTerm}
            onSearchTermChange={setProductSearchTerm}
            stockRefreshKey={stockRefreshKey}
          />
        )
      case 'charifa':
        return (
          <CharifaBeautyPOS
            key={`charifa-${stockRefreshKey}`}
            selectedContact={selectedContact}
            onSelectContact={setSelectedContact}
            onAddToCart={handleAddToCart}
            searchTerm={productSearchTerm}
            onSearchTermChange={setProductSearchTerm}
            stockRefreshKey={stockRefreshKey}
          />
        )
      case 'consignations':
        return <ConsignationPOS onPartnerStockChange={setConsignationStockSummary} />
      case 'shopifyCasa':
        return <ShopifyPOS depotId="shopifyCasa" />
      case 'shopifyTetouan':
        return <ShopifyPOS depotId="shopifyTetouan" />
      default:
        return <p className="text-slate-500">Dépôt non configuré</p>
    }
  }

  function renderCashContent() {
    if (!posContext.hasCashRegister) {
      return (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-8 text-center">
          <p className="text-[12px] text-amber-700">
            La gestion de caisse n'est pas disponible pour ce dépôt
          </p>
        </div>
      )
    }

    return (
      <div className="grid grid-cols-2 gap-6">
        <div className="space-y-6">
          <CashRegister
            depotId={selectedDepot as 'sabaya' | 'charifa'}
            onRegisterChange={(reg) => {
              setCashRegister(reg)
              fetchStats()
            }}
          />
          {cashRegister && <CashMovements register={cashRegister} onMovementAdded={fetchStats} />}
        </div>
        <div>
          <CashReport depotId={selectedDepot as 'sabaya' | 'charifa'} />
        </div>
      </div>
    )
  }

  function renderTransactionsContent() {
    if (transactionsLoading) {
      return (
        <div className="py-12 text-center text-[12px] text-slate-500">
          Chargement des transactions...
        </div>
      )
    }

    if (transactionsError) {
      return (
        <div className="rounded-[26px] border border-rose-200/70 bg-rose-50/80 px-6 py-10 text-center shadow-[0_12px_30px_rgba(244,63,94,0.1)]">
          <p className="text-[12px] font-medium text-rose-600">{transactionsError}</p>
          <button
            type="button"
            onClick={fetchTransactions}
            className="mt-4 inline-flex items-center gap-1 rounded-full bg-rose-500 px-4 py-2 text-[12px] font-medium text-white shadow-sm transition hover:bg-rose-600"
          >
            <span className="msr msr-thin text-[14px]">refresh</span>
            Réessayer
          </button>
        </div>
      )
    }

    if (transactions.length === 0) {
      return (
        <div className="rounded-[26px] border border-white/60 bg-white/85 px-6 py-16 text-center text-[12px] text-slate-500 shadow-[0_12px_30px_rgba(15,23,42,0.06)]">
          Aucune transaction enregistrée pour ce dépôt pour le moment.
        </div>
      )
    }

    const hasSearch = transactionSearchTerm.trim().length > 0
    const pageOffset = (transactionPage - 1) * transactionsPerPage
    const pageStart = totalTransactions === 0 ? 0 : pageOffset + 1
    const pageEnd = totalTransactions === 0 ? 0 : Math.min(totalTransactions, pageOffset + paginatedTransactions.length)
    const canGoPrev = transactionPage > 1
    const canGoNext = transactionPage < totalTransactionPages
    const noMatchingTransactions = totalTransactions === 0

    const goToPreviousPage = () => {
      setTransactionPage((prev) => Math.max(1, prev - 1))
    }

    const goToNextPage = () => {
      setTransactionPage((prev) => Math.min(totalTransactionPages, prev + 1))
    }

    const showShippingColumn = selectedDepot === 'shopifyCasa' || selectedDepot === 'shopifyTetouan'

    return (
      <div className="space-y-5">
        {noMatchingTransactions ? (
          <div className="rounded-[26px] border border-white/60 bg-white/85 px-6 py-16 text-center text-[12px] text-slate-500 shadow-[0_12px_30px_rgba(15,23,42,0.06)]">
            {hasSearch ? "Aucune transaction ne correspond à cette recherche." : "Aucune transaction à afficher."}
          </div>
        ) : (
          <div className="pt-1 overflow-x-auto">
            <table className="min-w-[700px] w-full table-fixed text-[11px] leading-[18px] border-separate border-spacing-y-[6px] border-spacing-x-0 text-slate-600">
              <colgroup>
                <col className="w-[15%]" />
                <col className="w-[9%]" />
                <col className="w-[21%]" />
                <col className="w-[13%]" />
                <col className="w-[25%]" />
                <col className="w-[17%]" />
              </colgroup>
              <thead className="text-slate-500">
                <tr>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL} rounded-l-2xl`}>Date</th>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL}`}>
                    {showShippingColumn ? 'Livraison' : 'Type'}
                  </th>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL}`}>Client</th>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL}`}>Paiement</th>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL}`}>Articles</th>
                  <th className={`px-4 ${TRANSACTION_TABLE_HEADER_CELL} rounded-r-2xl`}>Montant</th>
                </tr>
              </thead>
              <tbody>
                {paginatedTransactions.map((sale, idx) => {
                  const rowIndex = pageOffset + idx
                  const isShaded = rowIndex % 2 === 1
                  const cellBg = isShaded ? 'bg-black/[0.05]' : 'bg-transparent'
                  const hoverBg = isShaded ? 'group-hover:bg-black/[0.08]' : 'group-hover:bg-white/35'
                  const baseCell = `px-3 py-1.5 text-[12px] text-slate-600 text-center align-middle transition-colors ${cellBg} ${hoverBg}`
                  const typeCell = `px-3 py-1.5 text-center text-slate-600 align-middle transition-colors ${cellBg} ${hoverBg}`
                  const saleId = sale.id ? String(sale.id) : ''
                  const reference = sale.sale_number?.trim()
                    ? sale.sale_number
                    : saleId
                      ? saleId.slice(0, 8).toUpperCase()
                      : 'N/A'
                  const paymentLabel = sale.payment_method
                    ? PAYMENT_LABELS[sale.payment_method] ?? sale.payment_method
                    : 'Non renseigné'
                  const discountValue = sale.discount_amount || 0
                  const paymentIcon =
                    (sale.payment_method ? PAYMENT_ICONS[sale.payment_method] : undefined) ?? 'payments'
                  const lines = sale.lines || []
                  const lineCount = lines.length
                  const totalItems = lines.reduce((sum, line) => sum + (line.quantity || 0), 0)
                  const itemSummary =
                    totalItems > 1
                      ? `${totalItems} articles`
                      : totalItems === 1
                        ? '1 article'
                        : 'Aucun article'
                  const visibleLines = lines.slice(0, 3)
                  const remainingLines = Math.max(0, lineCount - visibleLines.length)
                  const contactName = sale.contact?.full_name || 'Client non renseigné'
                  const contactCompany = sale.contact?.company
                  const contactPhone = sale.contact?.phone ? formatPhoneNumber(sale.contact.phone) : null
                  const createdAtLabel = sale.created_at ? formatDateTime(sale.created_at) : null
                  const updatedAtLabel =
                    sale.updated_at && sale.updated_at !== sale.created_at ? formatDateTime(sale.updated_at) : null
                  const saleDateLabel = sale.sale_date ? formatDateTime(sale.sale_date) : null
                  const shortInternalId = saleId ? `${saleId.slice(0, 8)}…` : null

                  return (
                    <tr key={sale.id ?? sale.sale_number} className="group align-top">
                      <td className={`${baseCell} rounded-l-2xl text-[11px] text-slate-500`}>
                        <div className="flex flex-col items-center gap-1">
                          <p className="text-[8px]">{saleDateLabel ?? 'Date non renseignée'}</p>
                          {createdAtLabel && (!saleDateLabel || createdAtLabel !== saleDateLabel) ? (
                            <p className="text-[8px]">Créée {createdAtLabel}</p>
                          ) : null}
                          {updatedAtLabel ? <p className="text-[8px]">Mise à jour {updatedAtLabel}</p> : null}
                          {sale.created_by ? <p className="text-[8px]">Par {sale.created_by}</p> : null}
                        </div>
                      </td>
                      <td className={typeCell}>
                        {showShippingColumn ? (
                          <div className="flex flex-col items-center">
                            <span className="text-[11px] font-semibold text-slate-700">
                              {sale.shipping_fee !== null && sale.shipping_fee !== undefined
                                ? `${formatFr(sale.shipping_fee, 2)} DH`
                                : '—'}
                            </span>
                            <span className="text-[8px] uppercase tracking-[0.2em] text-slate-400">Par commande</span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-white/50 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.14em] text-slate-500 ring-1 ring-slate-200/50">
                            Vente
                          </span>
                        )}
                      </td>
                      <td className={`${baseCell} whitespace-normal`}>
                        <p className="text-[10px] font-medium text-slate-700">{contactName}</p>
                        {contactCompany ? <p className="text-[9px] text-slate-500">{contactCompany}</p> : null}
                        {contactPhone ? <p className="text-[9px] text-slate-500">{contactPhone}</p> : null}
                      </td>
                      <td className={baseCell}>
                        <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-slate-500">
                          <span className="msr msr-thin text-[14px]" aria-hidden="true">
                            {paymentIcon}
                          </span>
                          {paymentLabel}
                        </span>
                      </td>
                      <td className={baseCell}>
                        <div className="flex flex-col items-center space-y-1 text-[9px] text-slate-500">
                          {visibleLines.length > 0 ? (
                            visibleLines.map((line) => (
                              <p
                                key={
                                  line.id ??
                                  line.product_id ??
                                  line.pack_id ??
                                  `${line.product_name ?? 'article'}-${line.quantity}`
                                }
                                className="flex items-center justify-center gap-2"
                              >
                                <span className="text-[8px] font-semibold text-slate-500">{line.quantity ?? 0}×</span>
                                <span className="truncate text-[8px] text-slate-700">
                                  {line.product_name || 'Produit sans nom'}
                                </span>
                                {line.pack_id ? (
                                  <span className="inline-flex items-center rounded-full bg-purple-50 px-1.5 py-[1px] text-[7px] font-semibold uppercase tracking-[0.05em] text-purple-600">
                                    Pack
                                  </span>
                                ) : null}
                              </p>
                            ))
                          ) : (
                            <p className="text-slate-400">Aucun article</p>
                          )}
                          {remainingLines > 0 ? (
                            <p className="text-slate-400">
                              +{remainingLines} article{remainingLines > 1 ? 's' : ''} supplémentaire{remainingLines > 1 ? 's' : ''}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className={`${baseCell} rounded-r-2xl`}>
                        <p className="text-[13px] font-semibold text-emerald-600">
                          {formatFr(sale.total_amount, 2)} DH
                        </p>
                        <div className="mt-1 space-y-0.5 text-[8px] text-slate-500">
                          <p>Sous-total {formatFr(sale.subtotal_amount, 2)} DH</p>
                          {discountValue > 0 ? (
                            <p className="text-rose-500">Remise −{formatFr(discountValue, 2)} DH</p>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[10px] text-slate-500 min-w-[120px]">
            {noMatchingTransactions ? 'Aucun résultat' : `${pageStart}-${pageEnd} sur ${totalTransactions}`}
          </p>
          <div className="flex flex-1 items-center justify-center min-w-[160px]">
            <div className="inline-flex items-center justify-center rounded-full bg-black/5 px-1 py-0.5">
              <button
                type="button"
                onClick={goToPreviousPage}
                disabled={!canGoPrev}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  canGoPrev ? 'text-slate-600 hover:bg-black/10' : 'cursor-not-allowed text-slate-400'
                }`}
                aria-label="Page précédente"
              >
                <span className="msr msr-thin text-[16px]" aria-hidden="true">
                  chevron_left
                </span>
              </button>
              <div className="mx-1 inline-flex min-w-[92px] items-center justify-center rounded-full bg-white/80 px-4 py-1 text-[10px] font-medium text-slate-600 shadow">
                Page {transactionPage} / {totalTransactionPages}
              </div>
              <button
                type="button"
                onClick={goToNextPage}
                disabled={!canGoNext}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  canGoNext ? 'text-slate-600 hover:bg-black/10' : 'cursor-not-allowed text-slate-400'
                }`}
                aria-label="Page suivante"
              >
                <span className="msr msr-thin text-[16px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </div>
          <div className="inline-flex items-center gap-1 rounded-2xl bg-black/5 p-0.5 min-w-[150px] justify-end">
            {([10, 50, 100] as const).map((option) => {
              const isActive = transactionsPerPage === option
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTransactionsPerPage(option)}
                  className={`h-8 min-w-[40px] rounded-2xl px-3 text-[10px] font-medium transition-colors ${
                    isActive ? 'bg-white/70 text-slate-900 shadow' : 'text-slate-600 hover:bg-black/10'
                  }`}
                  aria-pressed={isActive}
                >
                  <span aria-hidden="true">{option}</span>
                  <span className="sr-only">{`Afficher ${option} transactions`}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <MacWindow
      title={primaryTabLabel}
      dockId="pos"
      restoreSignal={restoreKey}
      centerVertically
      allowOverflow
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
      onLayoutChange={({ maximized }) => setIsFullscreen(maximized)}
    >
      <div className="relative h-full text-slate-800">
        {!isFullscreen && (
          <aside
            ref={sidebarRef}
            className="absolute -left-[150px] top-[74px] w-[132px] z-20"
            aria-label="Sélection du dépôt"
          >
            <div
              className="rounded-2xl px-1.5 py-2"
              style={{
                background: 'rgba(255, 255, 255, 0.1)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.15)',
              }}
            >
              <nav className="grid gap-1">
                {POS_DEPOTS.map((depot) => (
                  <button
                    key={depot.id}
                    type="button"
                    onClick={() => {
                      setSelectedDepot(depot.id)
                      setActiveTab('pos')
                    }}
                    className={`inline-flex items-center gap-2 px-2 h-[28px] rounded-2xl text-[10.5px] transition-colors w-full justify-start whitespace-nowrap ${
                      selectedDepot === depot.id
                        ? 'bg-white/65 text-slate-700 font-medium shadow-sm'
                        : inactiveDepotClasses
                    }`}
                    aria-current={selectedDepot === depot.id}
                  >
                    <span className="msr msr-thin" style={{ fontSize: 'calc(11px * 1.15)' }}>
                      {depot.icon}
                    </span>
                    <span className="truncate">{depot.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        )}

        {!isFullscreen && posContext.hasCart && activeTab === 'pos' && (
          <aside
            className="absolute right-[-327px] top-[62%] -translate-y-1/2 w-[310px] z-20"
            aria-label="Panier"
          >
            <div
              className="rounded-2xl bg-white/80 px-3.5 pt-5 pb-4 shadow-lg backdrop-blur-lg origin-top-left flex flex-col"
              style={{
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.18)',
                transform: 'scale(0.8)',
              }}
            >
              <Cart
                cart={cart}
                depotId={selectedDepot}
                discountPct={discountPct}
                notes={notes}
                paymentMethod={paymentMethod}
                paymentOptions={posContext.paymentMethods.map((id) => ({
                  id,
                  label:
                    id === 'cash'
                      ? 'Espèces'
                      : id === 'card'
                        ? 'Carte'
                        : id === 'transfer'
                          ? 'Virement'
                          : id === 'check'
                            ? 'Chèque'
                            : 'Crédit',
                }))}
                onUpdateQuantity={handleUpdateQuantity}
                onRemoveLine={handleRemoveLine}
                onSetLineDiscount={handleSetLineDiscount}
                onSetDiscount={setDiscountPct}
                onSetNotes={setNotes}
                onSetPaymentMethod={setPaymentMethod}
                onClearCart={handleClearCart}
                onCheckout={handleCheckout}
                selectedContact={selectedContact}
                onSelectContact={setSelectedContact}
                contactCategory={posContext.contactCategory}
                contactSelectorEnabled={posContext.requiresContact || Boolean(posContext.contactCategory)}
                contactRequired={posContext.requiresContact}
              />
            </div>
          </aside>
        )}
        {!isFullscreen &&
          selectedDepot === 'consignations' &&
          activeTab === 'pos' &&
          consignationStockSummary &&
          consignationStockSummary.rows.length > 0 && (
            <aside
              className="absolute right-[-269px] top-[60%] -translate-y-1/2 w-[258px] z-10"
              aria-label="Stock partenaire consignation"
            >
              <div
                className="rounded-2xl bg-white/85 px-3.5 pt-4 pb-3 shadow-lg backdrop-blur"
                style={{
                  border: '1px solid rgba(255, 255, 255, 0.35)',
                  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.18)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                      Stock prêté
                    </p>
                    <p className="text-[13px] font-semibold text-slate-700">
                      {consignationStockSummary.partner.full_name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[18px] font-semibold text-slate-700 leading-tight">
                      {formatFr(consignationStockSummary.totals.quantity, 0)} pcs
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {consignationStockSummary.totals.references} réf.
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-[50vh] overflow-y-auto pr-1">
                  {consignationStockSummary.rows.slice(0, 4).map((row) => (
                    <article
                      key={row.id}
                      className="flex items-center gap-2 rounded-xl border border-white/60 bg-white/95 px-2.5 py-2 shadow-sm"
                    >
                      <div className="h-9 w-9 flex-shrink-0 overflow-hidden rounded-lg bg-slate-100">
                        {row.image ? (
                          <img src={row.image} alt={row.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-400">
                            <span className="msr text-[14px]">inventory_2</span>
                          </div>
                        )}
                      </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium text-slate-700 truncate">{row.name}</p>
                          <p className="text-[10px] text-slate-500">{formatFr(row.price || 0, 2)} DH</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[12px] font-semibold text-slate-700">{formatFr(row.quantity, 0)}</p>
                          <p className="text-[9px] text-slate-500">
                            {row.lastInventoryAt
                              ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(
                                new Date(row.lastInventoryAt)
                              )
                            : 'Jamais déclaré'}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
                {consignationStockSummary.rows.length > 4 && (
                  <p className="mt-2 text-[10px] text-slate-500 text-center">
                    +{consignationStockSummary.rows.length - 4} autres références
                  </p>
                )}
              </div>
            </aside>
          )}

        <div className="relative h-full -mr-4 overflow-hidden pt-2">
          <section className="relative h-full">
            <div
              ref={mainScrollbar.scrollRef}
              className="slim-scrollbar h-full overflow-y-auto pr-4"
              onScroll={mainScrollbar.handleScroll}
            >
              <div className="pl-6 pr-6 pt-1 pb-6">
                <nav className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 rounded-2xl bg-black/5 p-0.5">
                    <button
                      onClick={() => setActiveTab('pos')}
                      className={`h-8 rounded-2xl px-3 text-[10px] font-medium transition-colors ${
                        activeTab === 'pos'
                          ? 'bg-white/70 text-slate-900 shadow'
                          : 'text-slate-700 hover:bg-black/10'
                      }`}
                    >
                      {primaryTabLabel}
                    </button>
                    <button
                      onClick={() => setActiveTab('transactions')}
                      className={`h-8 rounded-2xl px-3 text-[10px] font-medium transition-colors ${
                        activeTab === 'transactions'
                          ? 'bg-white/70 text-slate-900 shadow'
                          : 'text-slate-700 hover:bg-black/10'
                      }`}
                    >
                      Transactions
                    </button>
                    {posContext.hasCashRegister && (
                      <button
                        onClick={() => setActiveTab('cash')}
                        className={`h-8 rounded-2xl px-3 text-[10px] font-medium transition-colors ${
                          activeTab === 'cash'
                            ? 'bg-white/70 text-slate-900 shadow'
                            : 'text-slate-700 hover:bg-black/10'
                        }`}
                      >
                        Gestion Caisse
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {activeTab === 'pos' && (
                      <div className="relative">
                        <svg
                          viewBox="0 0 20 20"
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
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
                          type="search"
                          placeholder="Rechercher un produit..."
                          value={productSearchTerm}
                          onChange={(e) => setProductSearchTerm(e.target.value)}
                          className="h-8 w-[230px] rounded-full border border-slate-200 bg-white/80 pl-9 pr-3 text-[12px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
                        />
                      </div>
                    )}
                    {activeTab === 'transactions' && (
                      <div className="relative">
                        <svg
                          viewBox="0 0 20 20"
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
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
                          type="search"
                          placeholder="Rechercher une transaction..."
                          value={transactionSearchTerm}
                          onChange={(event) => setTransactionSearchTerm(event.target.value)}
                          className="h-8 w-[230px] rounded-full border border-slate-200 bg-white/80 pl-9 pr-3 text-[10px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
                        />
                      </div>
                    )}
                  </div>
                </nav>

                <section className="grid grid-cols-3 gap-3">
                  {depotStats.map((stat) => {
                    const theme = KPI_THEME_STYLES[stat.theme]
                    return (
                      <article
                        key={stat.id}
                        className={`group relative overflow-hidden rounded-[26px] bg-gradient-to-br ${theme.cardBorder} p-[1.5px] shadow-[0_12px_30px_rgba(15,23,42,0.08)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_22px_46px_rgba(15,23,42,0.12)]`}
                      >
                        <div
                          className={`relative flex items-start justify-between rounded-[24px] bg-gradient-to-br ${theme.cardGradient} px-5 py-4 backdrop-blur`}
                        >
                          <span
                            aria-hidden
                            className={`pointer-events-none absolute -left-8 -top-12 h-32 w-32 rounded-full ${theme.accentLight} opacity-60 blur-3xl transition-opacity duration-500 group-hover:opacity-80`}
                          />
                          <div className="relative">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500/80">
                              {stat.label}
                            </p>
                            <p className={`mt-2 text-[19px] font-semibold tracking-tight ${theme.value}`}>
                              {stat.value}
                            </p>
                          </div>
                          <span
                            className={`relative inline-flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-white/80 transition-all duration-300 group-hover:scale-[1.05] ${theme.iconRing} self-center`}
                          >
                            <span
                              aria-hidden
                              className={`absolute inset-0 bg-gradient-to-br ${theme.iconGradient} opacity-95`}
                            />
                            <span className="relative msr msr-thin text-[20px]">{stat.icon}</span>
                          </span>
                        </div>
                      </article>
                    )
                  })}
                </section>

                <section className="mt-5">
                  {activeTab === 'pos' && renderPOSContent()}
                  {activeTab === 'transactions' && renderTransactionsContent()}
                  {activeTab === 'cash' && renderCashContent()}
                </section>
              </div>
            </div>
          </section>
          {mainScrollbar.scrollMetrics.canScroll ? (
            <div
              ref={mainScrollbar.trackRef}
              className="absolute inset-y-1 flex w-6 justify-end"
              style={{ right: '19px' }}
              onPointerEnter={mainScrollbar.handleTrackPointerEnter}
              onPointerLeave={mainScrollbar.handleTrackPointerLeave}
            >
              <div
                className={`pointer-events-auto w-1.5 rounded-full bg-slate-900/35 transition-opacity duration-150 ${mainScrollbar.draggingScrollbar ? 'cursor-grabbing' : 'cursor-grab'}`}
                style={{
                  height: `${mainScrollbar.scrollMetrics.thumbHeight}px`,
                  transform: `translateY(${mainScrollbar.scrollMetrics.thumbTop}px)`,
                  opacity:
                    mainScrollbar.scrollMetrics.canScroll &&
                    (mainScrollbar.scrollbarActive ||
                      mainScrollbar.hoveringScrollbar ||
                      mainScrollbar.draggingScrollbar)
                      ? 1
                      : 0,
                }}
                onPointerDown={mainScrollbar.handleThumbPointerDown}
              />
            </div>
          ) : null}
        </div>
      </div>
    </MacWindow>
  )
}
