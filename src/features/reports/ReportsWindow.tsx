import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'
import { bounceDockIcon, setDockMinimized, setDockOpen } from '@/shared/dock/dockState'
import { useWallpaperTone } from '@/shared/hooks/useWallpaperTone'
import { normalizeSaleLineItems } from '@/shared/api/pos'

export type ReportsWindowProps = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type Status = 'idle' | 'loading' | 'success' | 'error'
type PeriodValue = '30d' | '90d' | '365d'
type ReportChannel = 'global' | 'sabaya' | 'charifa' | 'consignations' | 'shopifyCasa' | 'shopifyTetouan'

type SaleRow = {
  id: string
  sale_date: string | null
  created_at: string | null
  total_amount: number | string | null
  subtotal_amount: number | string | null
  discount_amount: number | string | null
  depot_id: string | null
  payment_method: string | null
  line_items?: unknown
}

type SaleLineRow = {
  sale_id: string
  product_id: string | null
  product_name: string | null
  quantity: number | string | null
  unit_price: number | string | null
  total_price: number | string | null
  pack_id: string | null
}

type StockRow = {
  product_id: string | null
  unit_cost: number | string | null
  total_cost: number | string | null
  total_quantity: number | string | null
}

type ProductRow = {
  id: string | null
  category: string | null
  name: string | null
}

type CashMovementRow = {
  id: string
  type: string | null
  amount: number | string | null
  created_at: string | null
}

type TimelineDay = {
  key: string
  label: string
  date: Date
}

type ReportDataset = {
  periodDays: number
  startDate: Date
  endDate: Date
  previousStartDate: Date
  timelineDays: TimelineDay[]
  currentSales: SaleRow[]
  previousSales: SaleRow[]
  saleLinesBySale: Map<string, SaleLineRow[]>
  costByProduct: Map<string, number>
  productCategories: Map<string, string>
  cashMovements: CashMovementRow[]
}

type Recommendation = {
  title: string
  description: string
  tone: 'info' | 'warning' | 'success'
}

type ReportView = {
  summary: {
    totalRevenue: number
    previousRevenue: number
    saleCount: number
    averageTicket: number
    growthPct: number
    netMargin: number
    marginPct: number
    discountPct: number
  }
  timeline: Array<{ key: string; label: string; revenue: number; target: number }>
  channelBreakdown: Array<{ id: ReportChannel; label: string; share: number; value: number; icon: string }>
  payments: Array<{ id: string; label: string; value: number; share: number }>
  categories: Array<{ label: string; value: number; share: number }>
  topProducts: Array<{ label: string; revenue: number; quantity: number }>
  cashFlow: { incoming: number; outgoing: number; balance: number }
  recommendations: Recommendation[]
}

const PERIOD_OPTIONS: Array<{ value: PeriodValue; label: string; days: number }> = [
  { value: '30d', label: '30 jours', days: 30 },
  { value: '90d', label: '90 jours', days: 90 },
  { value: '365d', label: '12 mois', days: 365 },
]

const CHANNEL_OPTIONS: Array<{ id: ReportChannel; label: string; icon: string }> = [
  { id: 'global', label: 'Global', icon: 'public' },
  { id: 'sabaya', label: 'Sabaya', icon: 'inventory_2' },
  { id: 'charifa', label: 'Charifa Beauty', icon: 'storefront' },
  { id: 'consignations', label: 'Consignations', icon: 'assignment_return' },
  { id: 'shopifyCasa', label: 'Shopify Casa', icon: 'shopping_bag' },
  { id: 'shopifyTetouan', label: 'Shopify Tétouan', icon: 'shopping_bag' },
]

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Espèces',
  card: 'Carte',
  transfer: 'Virement',
  check: 'Chèque',
  credit: 'Crédit',
}

const CHANNEL_LOOKUP: Record<ReportChannel, (typeof CHANNEL_OPTIONS)[number]> = CHANNEL_OPTIONS.reduce(
  (acc, option) => {
    acc[option.id] = option
    return acc
  },
  {} as Record<ReportChannel, (typeof CHANNEL_OPTIONS)[number]>
)

const DEPOT_CHANNEL_OPTIONS = CHANNEL_OPTIONS.filter((option) => option.id !== 'global')
const DEPOT_CHANNEL_SET = new Set<ReportChannel>(DEPOT_CHANNEL_OPTIONS.map((option) => option.id))

function isDepotChannel(value: string | null | undefined): value is Exclude<ReportChannel, 'global'> {
  if (!value) return false
  return DEPOT_CHANNEL_SET.has(value as ReportChannel)
}

export function ReportsWindow({ open, openSignal = 0, onClose }: ReportsWindowProps) {
  const [status, setStatus] = useState<Status>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [dataset, setDataset] = useState<ReportDataset | null>(null)
  const [period, setPeriod] = useState<PeriodValue>('30d')
  const [channelFilter, setChannelFilter] = useState<ReportChannel>('global')
  const [reloadKey, setReloadKey] = useState(0)
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)
  const { scrollRef, trackRef, scrollMetrics, scrollbarActive, draggingScrollbar, handleScroll, handleThumbPointerDown, handleTrackPointerEnter, handleTrackPointerLeave } = useMacScrollbar({ dependencies: [dataset, status, period, channelFilter] })
  const [isFullscreen, setIsFullscreen] = useState(false)
  const sidebarRef = useRef<HTMLElement | null>(null)
  const [sidebarRect, setSidebarRect] = useState<DOMRect | null>(null)
  const wallpaperTone = useWallpaperTone({ sampleRect: sidebarRect })

  useEffect(() => {
    if (!open) return
    let cancelled = false
    async function load() {
      setStatus('loading')
      setErrorMessage(null)
      try {
        const option = PERIOD_OPTIONS.find((entry) => entry.value === period) ?? PERIOD_OPTIONS[0]
        const nextDataset = await loadReportDataset({ periodDays: option.days })
        if (cancelled) return
        setDataset(nextDataset)
        setStatus('success')
        bounceDockIcon('reports')
      } catch (error) {
        console.error('Reports window load failed', error)
        if (cancelled) return
        setStatus('error')
        setErrorMessage("Impossible de charger les rapports, réessayez.")
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [open, openSignal, period, reloadKey])

  useEffect(() => {
    if (!open) return
    setDockMinimized('reports', false)
    setDockOpen('reports', true)
  }, [open])

  useEffect(() => {
    if (open) {
      if (minimized) setRestoreKey((key) => key + 1)
      setMinimized(false)
    }
  }, [openSignal])

  useEffect(() => {
    return () => {
      setDockOpen('reports', false)
    }
  }, [])

  useEffect(() => {
    if (!open || isFullscreen) {
      setSidebarRect(null)
      return
    }
    if (typeof window === 'undefined') return
    const updateRect = () => {
      const current = sidebarRef.current
      if (!current) {
        setSidebarRect(null)
        return
      }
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
    if (typeof ResizeObserver !== 'undefined' && sidebarRef.current) {
      resizeObserver = new ResizeObserver(updateRect)
      resizeObserver.observe(sidebarRef.current)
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

  const view = useMemo(() => {
    if (!dataset) return null
    return buildReportView(dataset, channelFilter)
  }, [dataset, channelFilter])

  const channelMeta = useMemo(() => {
    return CHANNEL_LOOKUP[channelFilter] ?? CHANNEL_OPTIONS[0]
  }, [channelFilter])

  const sidebarInactiveClasses = useMemo(() => {
    return wallpaperTone === 'dark'
      ? 'text-white/90 hover:bg-white/15'
      : 'text-slate-500 hover:bg-white/50 hover:text-slate-700'
  }, [wallpaperTone])

  const sidebarGlassStyle = useMemo(() => {
    if (wallpaperTone === 'dark') {
      return {
        background: 'rgba(15, 23, 42, 0.45)',
        border: '1px solid rgba(255, 255, 255, 0.18)',
        boxShadow: '0 12px 30px rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
      } as CSSProperties
    }
    return {
      background: 'rgba(255, 255, 255, 0.12)',
      border: '1px solid rgba(255, 255, 255, 0.25)',
      boxShadow: '0 12px 30px rgba(15, 23, 42, 0.18)',
      backdropFilter: 'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
    } as CSSProperties
  }, [wallpaperTone])

  const handleExport = useCallback(() => {
    if (!view) return
    const csv = ['Date;Chiffre d’affaires (MAD);Objectif (MAD)']
    for (const point of view.timeline) {
      csv.push(`${point.key};${point.revenue.toFixed(2)};${point.target.toFixed(2)}`)
    }
    const blob = new Blob([csv.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `rapports_${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }, [view])

  if (!open || minimized) return null
  if (typeof document === 'undefined') return null

  return createPortal(
    <MacWindow
      title="Rapports"
      dockId="reports"
      restoreSignal={restoreKey}
      centerVertically
      allowOverflow
      onClose={() => {
        setDockOpen('reports', false)
        setDockMinimized('reports', false)
        onClose()
      }}
      onMinimize={() => {
        setMinimized(true)
        setDockMinimized('reports', true)
      }}
      onFocus={() => setDockOpen('reports', true)}
      onLayoutChange={({ maximized }) => setIsFullscreen(maximized)}
    >
      <div className="relative flex h-full flex-col rounded-[32px] bg-gradient-to-b from-white/98 via-white to-slate-50/90 text-slate-800">
        <div className="flex flex-wrap items-center justify-end gap-3 px-6 pb-4 pt-5">
          <div className="inline-flex items-center gap-2">
            {PERIOD_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  period === option.value
                    ? 'border-slate-300 bg-white text-slate-900 shadow-sm'
                    : 'border-transparent bg-slate-100 text-slate-500 hover:text-slate-700'
                }`}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              disabled={!view}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="msr text-[14px] text-slate-500" aria-hidden>
                download
              </span>
              Exporter (.csv)
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-300"
            >
              <span className="msr text-[14px] text-slate-500" aria-hidden>
                refresh
              </span>
              Actualiser
            </button>
          </div>
        </div>

        {!isFullscreen && (
          <aside
            ref={sidebarRef}
            className="hidden lg:block absolute -left-[150px] top-[74px] z-20 w-[132px]"
          >
            <div className="rounded-2xl px-1.5 py-2" style={sidebarGlassStyle}>
              <nav className="grid gap-1">
                {CHANNEL_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setChannelFilter(option.id)}
                    className={`inline-flex items-center gap-2 h-[28px] w-full justify-start rounded-2xl px-2 text-[10.5px] transition-colors ${
                      channelFilter === option.id
                        ? 'bg-white/85 text-slate-700 font-semibold shadow-sm'
                        : sidebarInactiveClasses
                    }`}
                    aria-current={channelFilter === option.id}
                  >
                    <span className="msr msr-thin" style={{ fontSize: 'calc(11px * 1.15)' }} aria-hidden>
                      {option.icon}
                    </span>
                    <span className="truncate">{option.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        )}

        <div className="flex-1 overflow-hidden">
          <div className="relative h-full">
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="absolute inset-0 overflow-y-auto px-6 pb-16 pt-6"
            >
              <div className="mb-5 flex flex-wrap items-center gap-2 lg:hidden">
                {CHANNEL_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                      channelFilter === option.id
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 shadow-[0_8px_20px_rgba(16,185,129,0.15)]'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700'
                    }`}
                    onClick={() => setChannelFilter(option.id)}
                  >
                    <span className="msr text-[14px] text-slate-500" aria-hidden>
                      {option.icon}
                    </span>
                    {option.label}
                  </button>
                ))}
              </div>

              {status === 'loading' && <LoadingState />}
              {status === 'error' && (
                <ErrorState
                  message={errorMessage ?? 'Une erreur est survenue.'}
                  onRetry={() => setReloadKey((key) => key + 1)}
                />
              )}
              {status === 'success' && view && (
                <div className="grid gap-6">
                  <SummaryGrid
                    summary={view.summary}
                    channelLabel={channelMeta.id === 'global' ? 'globale' : channelMeta.label}
                  />
                  <div className="grid gap-6 xl:grid-cols-[2fr,1fr]">
                    <TimelineCard timeline={view.timeline} />
                    <RecommendationsCard recommendations={view.recommendations} />
                  </div>
                  <div className="grid gap-6 lg:grid-cols-3">
                    <ChannelCard channels={view.channelBreakdown} active={channelFilter} />
                    <CashFlowCard cashFlow={view.cashFlow} />
                    <PaymentCard payments={view.payments} />
                  </div>
                  <div className="grid gap-6 lg:grid-cols-2">
                    <CategoriesCard categories={view.categories} />
                    <TopProductsCard products={view.topProducts} />
                  </div>
                </div>
              )}
            </div>
            {scrollMetrics.canScroll && (
              <div
                ref={trackRef}
                onPointerEnter={handleTrackPointerEnter}
                onPointerLeave={handleTrackPointerLeave}
                className={`pointer-events-none absolute right-2 top-2 bottom-2 w-3 rounded-full transition-opacity ${scrollbarActive || draggingScrollbar ? 'opacity-100' : 'opacity-0'}`}
              >
                <div
                  role="presentation"
                  className="pointer-events-auto mx-auto w-[6px] rounded-full bg-white/70"
                  style={{ height: `${scrollMetrics.thumbHeight}px`, transform: `translateY(${scrollMetrics.thumbTop}px)` }}
                  onPointerDown={handleThumbPointerDown}
                ></div>
              </div>
            )}
          </div>
        </div>
      </div>
    </MacWindow>,
    document.body
  )
}

function safeNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date
}


async function loadReportDataset({ periodDays }: { periodDays: number }): Promise<ReportDataset> {
  const endDate = new Date()
  const startDate = new Date(endDate)
  startDate.setHours(0, 0, 0, 0)
  startDate.setDate(startDate.getDate() - (periodDays - 1))
  const previousStart = new Date(startDate)
  previousStart.setDate(previousStart.getDate() - periodDays)

  const endIso = endDate.toISOString()
  const startIso = startDate.toISOString()
  const previousStartIso = previousStart.toISOString()

  const { data: salesRaw, error: salesError } = await supabase
    .from('sales')
    .select('id,total_amount,subtotal_amount,discount_amount,sale_date,created_at,depot_id,payment_method')
    .gte('sale_date', previousStartIso)
    .lte('sale_date', endIso)
    .order('sale_date', { ascending: true })

  if (salesError) throw salesError

  const currentSales: SaleRow[] = []
  const previousSales: SaleRow[] = []
  const typedSales = (salesRaw ?? []) as SaleRow[]
  for (const sale of typedSales) {
    const date = parseDate(sale.sale_date ?? sale.created_at)
    if (!date) continue
    if (date >= startDate) {
      currentSales.push(sale)
    } else {
      previousSales.push(sale)
    }
  }

  const [stockRes, productsRes, cashRes] = await Promise.all([
    supabase.from('inventory_stock').select('product_id,unit_cost,total_cost,total_quantity'),
    supabase.from('products').select('id,category,name'),
    supabase
      .from('cash_movements')
      .select('id,type,amount,created_at')
      .gte('created_at', startIso)
      .lte('created_at', endIso),
  ])

  if (stockRes.error) throw stockRes.error
  if (productsRes.error) throw productsRes.error
  if (cashRes.error) throw cashRes.error

  const saleLinesBySale = new Map<string, SaleLineRow[]>()
  for (const sale of typedSales) {
    if (!sale.id) continue
    const parsedLines = normalizeSaleLineItems((sale as any).line_items, sale.id)
    if (!parsedLines.length) continue
    saleLinesBySale.set(
      sale.id,
      parsedLines.map((line) => ({
        sale_id: sale.id,
        product_id: line.product_id ?? null,
        product_name: line.product_name ?? null,
        quantity: line.quantity ?? 0,
        unit_price: line.unit_price ?? 0,
        total_price: line.total_price ?? 0,
        pack_id: line.pack_id ?? null,
      })),
    )
  }

  const costByProduct = new Map<string, number>()
  for (const row of (stockRes.data ?? []) as StockRow[]) {
    if (!row.product_id) continue
    const unitCost = safeNumber(row.unit_cost)
    if (unitCost > 0) {
      costByProduct.set(row.product_id, unitCost)
      continue
    }
    const totalCost = safeNumber(row.total_cost)
    const totalQty = safeNumber(row.total_quantity)
    if (totalCost > 0 && totalQty > 0) {
      costByProduct.set(row.product_id, totalCost / totalQty)
    }
  }

  const productCategories = new Map<string, string>()
  for (const product of (productsRes.data ?? []) as ProductRow[]) {
    if (!product.id) continue
    const label = (product.category ?? '').trim()
    if (label) {
      productCategories.set(product.id, label)
    }
  }

  const timelineDays: TimelineDay[] = []
  for (let offset = 0; offset < periodDays; offset++) {
    const date = new Date(startDate)
    date.setDate(startDate.getDate() + offset)
    timelineDays.push({
      date,
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
    })
  }

  return {
    periodDays,
    startDate,
    endDate,
    previousStartDate: previousStart,
    timelineDays,
    currentSales,
    previousSales,
    saleLinesBySale,
    costByProduct,
    productCategories,
    cashMovements: (cashRes.data ?? []) as CashMovementRow[],
  }
}

function buildReportView(dataset: ReportDataset, channelFilter: ReportChannel): ReportView {
  const matchesChannel = (sale: SaleRow) => channelFilter === 'global' || sale.depot_id === channelFilter
  const currentSales = dataset.currentSales.filter(matchesChannel)
  const previousSales = dataset.previousSales.filter(matchesChannel)

  const totalRevenue = currentSales.reduce((sum, sale) => sum + safeNumber(sale.total_amount ?? sale.subtotal_amount), 0)
  const previousRevenue = previousSales.reduce((sum, sale) => sum + safeNumber(sale.total_amount ?? sale.subtotal_amount), 0)
  const saleCount = currentSales.length
  const averageTicket = saleCount ? totalRevenue / saleCount : 0
  const totalDiscount = currentSales.reduce((sum, sale) => sum + safeNumber(sale.discount_amount), 0)

  let estimatedCost = 0
  const productTotals = new Map<string, { revenue: number; quantity: number }>()
  const categoryTotals = new Map<string, number>()
  const relevantSaleIds = new Set(currentSales.map((sale) => sale.id))
  for (const saleId of relevantSaleIds) {
    const lines = dataset.saleLinesBySale.get(saleId) ?? []
    for (const line of lines) {
      const quantity = safeNumber(line.quantity) || 0
      const totalPrice = safeNumber(line.total_price)
      const fallbackUnit = safeNumber(line.unit_price)
      if (quantity > 0) {
        const costBase = line.pack_id
          ? (totalPrice > 0 ? totalPrice * 0.55 : fallbackUnit * 0.5)
          : dataset.costByProduct.get(line.product_id ?? '') ?? fallbackUnit * 0.45
        estimatedCost += costBase * quantity
      }
      const label = (line.product_name ?? '').trim() || 'Produit'
      const entry = productTotals.get(label) ?? { revenue: 0, quantity: 0 }
      entry.revenue += totalPrice > 0 ? totalPrice : fallbackUnit * quantity
      entry.quantity += quantity
      productTotals.set(label, entry)
      const category = line.product_id ? dataset.productCategories.get(line.product_id) ?? 'Non classé' : 'Non classé'
      categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + (totalPrice > 0 ? totalPrice : fallbackUnit * quantity))
    }
  }

  const netMargin = totalRevenue - estimatedCost
  const marginPct = totalRevenue > 0 ? (netMargin / totalRevenue) * 100 : 0
  const discountPct = totalRevenue + totalDiscount > 0 ? (totalDiscount / (totalRevenue + totalDiscount)) * 100 : 0
  const growthPct = previousRevenue > 0 ? ((totalRevenue - previousRevenue) / previousRevenue) * 100 : totalRevenue > 0 ? 100 : 0

  const dayRevenue = new Map<string, number>()
  for (const sale of currentSales) {
    const dayKey = (sale.sale_date ?? sale.created_at ?? '').slice(0, 10)
    if (!dayKey) continue
    dayRevenue.set(dayKey, (dayRevenue.get(dayKey) ?? 0) + safeNumber(sale.total_amount ?? sale.subtotal_amount))
  }

  const targetTotal = previousRevenue > 0 ? previousRevenue * 1.08 : totalRevenue
  const dailyTarget = dataset.periodDays > 0 ? targetTotal / dataset.periodDays : 0
  const timeline = dataset.timelineDays.map((day, index) => ({
    key: day.key,
    label: day.label,
    revenue: dayRevenue.get(day.key) ?? 0,
    target: dailyTarget * (index + 1),
  }))

  const depotTotals = new Map<ReportChannel, number>()
  for (const sale of dataset.currentSales) {
    if (!isDepotChannel(sale.depot_id)) continue
    const depotId = sale.depot_id as ReportChannel
    depotTotals.set(depotId, (depotTotals.get(depotId) ?? 0) + safeNumber(sale.total_amount ?? sale.subtotal_amount))
  }
  const totalDepotRevenue = Array.from(depotTotals.values()).reduce((sum, value) => sum + value, 0)
  const channelBreakdown = DEPOT_CHANNEL_OPTIONS.map((option) => {
    const value = depotTotals.get(option.id) ?? 0
    return {
      id: option.id,
      label: option.label,
      icon: option.icon,
      value,
      share: totalDepotRevenue > 0 ? (value / totalDepotRevenue) * 100 : 0,
    }
  })

  const payments = Object.entries(
    currentSales.reduce<Record<string, number>>((acc, sale) => {
      const method = sale.payment_method ?? 'unknown'
      acc[method] = (acc[method] ?? 0) + safeNumber(sale.total_amount ?? sale.subtotal_amount)
      return acc
    }, {})
  )
    .map(([method, value]) => ({
      id: method,
      label: PAYMENT_LABELS[method] ?? method,
      value,
      share: totalRevenue > 0 ? (value / totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value)

  const categories = Array.from(categoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, value]) => ({
      label,
      value,
      share: totalRevenue > 0 ? (value / totalRevenue) * 100 : 0,
    }))

  const topProducts = Array.from(productTotals.entries())
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .slice(0, 5)
    .map(([label, data]) => ({ label, revenue: data.revenue, quantity: data.quantity }))

  const cashFlow = dataset.cashMovements.reduce(
    (acc, movement) => {
      const amount = safeNumber(movement.amount)
      if (movement.type === 'out') {
        acc.outgoing += amount
      } else {
        acc.incoming += amount
      }
      return acc
    },
    { incoming: 0, outgoing: 0, balance: 0 }
  )
  cashFlow.balance = cashFlow.incoming - cashFlow.outgoing

  const recommendations = buildRecommendations({
    summary: { totalRevenue, growthPct, marginPct },
    channelBreakdown,
    payments,
  })

  return {
    summary: {
      totalRevenue,
      previousRevenue,
      saleCount,
      averageTicket,
      growthPct,
      netMargin,
      marginPct,
      discountPct,
    },
    timeline,
    channelBreakdown,
    payments,
    categories,
    topProducts,
    cashFlow,
    recommendations,
  }
}

function buildRecommendations({
  summary,
  channelBreakdown,
  payments,
}: {
  summary: { totalRevenue: number; growthPct: number; marginPct: number }
  channelBreakdown: ReportView['channelBreakdown']
  payments: ReportView['payments']
}): Recommendation[] {
  const recs: Recommendation[] = []
  if (summary.totalRevenue === 0) {
    return [
      {
        title: 'Aucune vente sur la période',
        description: 'Enregistrez vos ventes pour alimenter les rapports en temps réel.',
        tone: 'info',
      },
    ]
  }

  if (summary.growthPct < 0) {
    recs.push({
      title: 'C.A en repli',
      description: "Activez une campagne CRM ou poussez une promotion flash pour relancer le volume.",
      tone: 'warning',
    })
  }

  if (summary.marginPct < 25) {
    recs.push({
      title: 'Marge sous pression',
      description: 'Analysez les remises agressives et renégociez les coûts fournisseurs les plus lourds.',
      tone: 'warning',
    })
  }

  const ecommerceShare = channelBreakdown
    .filter((entry) => entry.id === 'shopifyCasa' || entry.id === 'shopifyTetouan')
    .reduce((sum, entry) => sum + entry.share, 0)
  if (ecommerceShare < 15) {
    recs.push({
      title: 'E-commerce timidement représenté',
      description: 'Boostez Shopify (créateurs, social ads) pour capter la demande hors point de vente.',
      tone: 'info',
    })
  }

  const cashPayment = payments.find((entry) => entry.id === 'cash')
  if (cashPayment && cashPayment.share > 60) {
    recs.push({
      title: 'Dépendance aux espèces',
      description: 'Favorisez les moyens digitaux pour fiabiliser le cash-flow et réduire le risque.',
      tone: 'info',
    })
  }

  if (!recs.length) {
    recs.push({
      title: 'Tendance solide',
      description: 'Le mix canal + paiements est équilibré, poursuivez les actions en cours.',
      tone: 'success',
    })
  }

  return recs.slice(0, 3)
}

function formatCurrencyMad(value: number, decimals = 0) {
  return `${formatFr(value, decimals)} DH`
}

function SummaryGrid({ summary, channelLabel }: { summary: ReportView['summary']; channelLabel: string }) {
  const items = [
    {
      label: 'Chiffre d’affaires',
      value: formatCurrencyMad(summary.totalRevenue, 0),
      helper:
        summary.previousRevenue > 0
          ? `${summary.growthPct >= 0 ? '+' : ''}${formatFr(summary.growthPct, 1)}% vs période précédente`
          : 'Pas d’historique',
      icon: 'stacked_bar_chart',
    },
    {
      label: 'Panier moyen',
      value: formatCurrencyMad(summary.averageTicket, 2),
      helper: `${summary.saleCount} ventes sur la période`,
      icon: 'shopping_cart',
    },
    {
      label: 'Marge nette',
      value: formatCurrencyMad(summary.netMargin, 0),
      helper: `${formatFr(summary.marginPct, 1)}% · remises ${formatFr(summary.discountPct, 1)}%`,
      icon: 'percent',
    },
  ]
  return (
    <section className="rounded-[26px] border border-white/60 bg-white/85 p-6 shadow-[0_25px_55px_rgba(15,23,42,0.25)] backdrop-blur">
      <div className="mb-4 flex items-center justify-between text-[12px] font-semibold text-slate-600">
        <span className="inline-flex items-center gap-1">
          <span className="msr msr-thin text-[16px] text-emerald-500" aria-hidden>
            monitoring
          </span>
          Vue {channelLabel}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="rounded-3xl border border-black/5 bg-gradient-to-br from-white via-white to-slate-50 px-4 py-4 shadow-[0_15px_30px_rgba(15,23,42,0.08)]"
          >
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{item.label}</span>
              <span className="msr msr-thin text-[16px] text-slate-700" aria-hidden>
                {item.icon}
              </span>
            </div>
            <div className="mt-2 text-[20px] font-semibold text-slate-900">{item.value}</div>
            <div className="text-[11px] text-slate-500">{item.helper}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function TimelineCard({ timeline }: { timeline: ReportView['timeline'] }) {
  const maxValue = Math.max(...timeline.map((point) => point.revenue), 1)
  const width = Math.max(1, timeline.length - 1) * 60
  const height = 180
  const points = timeline.map((point, index) => {
    const x = index * 60
    const y = height - (point.revenue / maxValue) * (height - 20)
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
  })
  const targetPoints = timeline.map((point, index) => {
    const x = index * 60
    const y = height - (point.target / (timeline[timeline.length - 1]?.target || 1)) * (height - 20)
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
  })
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="flex items-center justify-between text-[12px] text-slate-500">
        <span className="font-semibold text-slate-700">Progression quotidienne</span>
        <span className="inline-flex items-center gap-1 text-emerald-600">
          <span className="msr msr-thin text-[16px]" aria-hidden>
            bolt
          </span>
          Objectif vs réalisé
        </span>
      </div>
      <svg viewBox={`0 0 ${Math.max(width, 1)} ${height}`} className="mt-4 h-48 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="reports-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity={0.4} />
            <stop offset="100%" stopColor="#34d399" stopOpacity={0.05} />
          </linearGradient>
        </defs>
        <path
          d={`${points.join(' ')} L ${(timeline.length - 1) * 60} ${height} L 0 ${height} Z`}
          fill="url(#reports-area)"
          stroke="#34d399"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <path d={targetPoints.join(' ')} stroke="#f97316" strokeDasharray="6 4" strokeWidth={2} fill="none" />
      </svg>
      <div className="mt-3 grid grid-cols-4 gap-2 text-[10px] text-slate-500">
        {timeline.map((point) => (
          <span key={point.key}>{point.label}</span>
        ))}
      </div>
    </section>
  )
}

function ChannelCard({ channels, active }: { channels: ReportView['channelBreakdown']; active: ReportChannel }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="flex items-center justify-between text-[12px] font-semibold text-slate-700">
        Contribution par canal
        <span className="text-[11px] text-slate-500">{active === 'global' ? 'Vue globale' : `Focus ${CHANNEL_LOOKUP[active]?.label ?? ''}`}</span>
      </div>
      <div className="mt-4 space-y-3">
        {channels.map((channel) => (
          <div key={channel.id}>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <div className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="msr msr-thin text-[15px] text-slate-400" aria-hidden>
                  {channel.icon}
                </span>
                {channel.label}
              </div>
              <span className="font-semibold text-slate-700">{formatFr(channel.share, 1)}%</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${channel.id === active || active === 'global' ? 'bg-gradient-to-r from-emerald-400 to-sky-500' : 'bg-slate-300'}`}
                style={{ width: `${Math.max(5, channel.share)}%` }}
              ></div>
            </div>
            <p className="text-[10px] text-slate-400">{formatCurrencyMad(channel.value, 0)}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function PaymentCard({ payments }: { payments: ReportView['payments'] }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-slate-700">
        <span className="msr msr-thin text-[16px] text-indigo-500" aria-hidden>
          payments
        </span>
        Modes de paiement
      </div>
      {payments.length === 0 ? (
        <p className="text-[12px] text-slate-500">Aucune vente sur la période.</p>
      ) : (
        <div className="space-y-3">
          {payments.map((payment) => (
            <div key={payment.id} className="rounded-2xl border border-slate-100 bg-slate-50 px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>{payment.label}</span>
                <span className="font-semibold text-slate-800">{formatFr(payment.share, 1)}%</span>
              </div>
              <div className="text-[12px] font-semibold text-slate-800">{formatCurrencyMad(payment.value, 0)}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function CategoriesCard({ categories }: { categories: ReportView['categories'] }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-slate-700">
        <span className="msr msr-thin text-[16px] text-pink-500" aria-hidden>
          category
        </span>
        Top catégories
      </div>
      {categories.length === 0 ? (
        <p className="text-[12px] text-slate-500">Les ventes ne sont pas catégorisées.</p>
      ) : (
        <div className="space-y-4">
          {categories.map((category) => (
            <div key={category.label}>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>{category.label}</span>
                <span className="font-semibold text-slate-700">{formatFr(category.share, 1)}%</span>
              </div>
              <div className="text-[12px] font-semibold text-slate-800">
                {formatCurrencyMad(category.value, 0)}
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-fuchsia-500" style={{ width: `${Math.max(8, category.share)}%` }}></div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TopProductsCard({ products }: { products: ReportView['topProducts'] }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-slate-700">
        <span className="msr msr-thin text-[16px] text-amber-500" aria-hidden>
          star
        </span>
        Produits les plus vendus
      </div>
      {products.length === 0 ? (
        <p className="text-[12px] text-slate-500">Aucune vente enregistrée.</p>
      ) : (
        <div className="divide-y divide-slate-100 text-[12px] text-slate-600">
          {products.map((product) => (
            <div key={product.label} className="flex items-center justify-between py-2">
              <div>
                <p className="font-semibold text-slate-800">{product.label}</p>
                <p className="text-[11px] text-slate-500">{product.quantity} unités</p>
              </div>
              <div className="text-[13px] font-semibold text-slate-900">
                {formatCurrencyMad(product.revenue, 0)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function CashFlowCard({ cashFlow }: { cashFlow: ReportView['cashFlow'] }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="mb-4 flex items-center justify-between text-[12px] font-semibold text-slate-700">
        Flux de trésorerie
        <span className="text-[11px] text-slate-500">Encaissements vs décaissements</span>
      </div>
      <div className="space-y-3 text-[12px]">
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3">
          <div className="text-emerald-600">Encaissements</div>
          <div className="text-[16px] font-semibold text-emerald-900">{formatCurrencyMad(cashFlow.incoming, 0)}</div>
        </div>
        <div className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3">
          <div className="text-rose-600">Décaissements</div>
          <div className="text-[16px] font-semibold text-rose-900">{formatCurrencyMad(cashFlow.outgoing, 0)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="text-slate-600">Balance période</div>
          <div className={`text-[16px] font-semibold ${cashFlow.balance >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {cashFlow.balance >= 0 ? '+' : ''}
            {formatCurrencyMad(cashFlow.balance, 0)}
          </div>
        </div>
      </div>
    </section>
  )
}

function RecommendationsCard({ recommendations }: { recommendations: Recommendation[] }) {
  return (
    <section className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_18px_40px_rgba(15,23,42,0.12)]">
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-slate-700">
        <span className="msr msr-thin text-[16px] text-slate-500" aria-hidden>
          tips_and_updates
        </span>
        Insights recommandés
      </div>
      <div className="space-y-3 text-[12px]">
        {recommendations.map((rec) => (
          <div
            key={rec.title}
            className={`rounded-2xl border px-4 py-3 ${
              rec.tone === 'warning'
                ? 'border-amber-200 bg-amber-50'
                : rec.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50'
                  : 'border-slate-200 bg-slate-50'
            }`}
          >
            <p className="text-[12px] font-semibold text-slate-800">{rec.title}</p>
            <p className="text-[11px] text-slate-600">{rec.description}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function LoadingState() {
  return (
    <div className="rounded-[26px] border border-slate-100 bg-white p-10 text-center text-slate-600 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      Chargement des rapports…
    </div>
  )
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-[26px] border border-rose-200 bg-rose-50/90 p-8 text-center text-rose-700">
      <p className="text-[13px] font-semibold">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-4 py-1.5 text-[11px] font-semibold text-rose-600"
      >
        <span className="msr text-[14px]" aria-hidden>
          refresh
        </span>
        Réessayer
      </button>
    </div>
  )
}
