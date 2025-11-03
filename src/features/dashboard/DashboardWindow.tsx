import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'
import { bounceDockIcon, setDockMinimized, setDockOpen } from '@/shared/dock/dockState'

type DashboardWindowProps = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type Status = 'idle' | 'loading' | 'success' | 'error'

type SalesRow = {
  id: string
  total_amount: number | string | null
  subtotal_amount: number | string | null
  discount_amount: number | string | null
  sale_date: string
  depot_id: string | null
  payment_method: string | null
}

type SaleLineRow = {
  sale_id: string
  product_id: string | null
  pack_id: string | null
  total_price: number | string | null
  quantity: number | string | null
  unit_price: number | string | null
  product_name: string | null
}

type ProductRow = {
  id: string
  name: string | null
  shopify_name: string | null
  category: string | null
  price: number | string | null
}

type ArrivalRow = {
  id: string
  arrival_type: string | null
  arrival_stage: string | null
  total_cost: number | string | null
  total_quantity: number | string | null
  unit_cost: number | string | null
  depot_quantities: Record<string, unknown> | null
  created_at: string | null
  updated_at: string | null
  cost_supplier_price: number | string | null
  cost_insurance: number | string | null
  cost_import_vat: number | string | null
  cost_lab_fees: number | string | null
  cost_internal_transport: number | string | null
  cost_documentation: number | string | null
  cost_bank_fees: number | string | null
  cost_customs_duties: number | string | null
  cost_forwarding_fees: number | string | null
  cost_maritime_transport: number | string | null
  cost_packaging: number | string | null
}

type InventoryStockRow = {
  product_id: string
  product_name: string | null
  product_category: string | null
  sale_price: number | string | null
  depot_quantities: Record<string, unknown> | null
  depot_alerts: Record<string, unknown> | null
  total_quantity: number | string | null
  total_cost: number | string | null
  unit_cost: number | string | null
}

type TransferRow = {
  id: string
  status: string | null
  quantity: number | string | null
  created_at: string | null
}

type CashMovementRow = {
  id: string
  type: string | null
  amount: number | string | null
  created_at: string | null
}

type MonthlyPoint = {
  key: string
  label: string
  revenue: number
  expenses: number
  transactions: number
}

type CategoryDatum = {
  label: string
  value: number
}

type CostBreakdownDatum = {
  label: string
  value: number
  color: string
}

type DepotBreakdownDatum = {
  depotId: string
  label: string
  quantity: number
}

type TopProductDatum = {
  label: string
  value: number
}

type MovementDatum = {
  label: string
  inbound: number
  outbound: number
  transfers: number
}

type AgingDatum = {
  label: string
  value: number
}

type PerformanceDatum = {
  label: string
  value: number
}

type DashboardData = {
  financialCards: Array<{
    id: 'revenue' | 'expenses' | 'profit' | 'averageTicket'
    label: string
    value: number
    changePct: number
    helper: string
  }>
  monthly: MonthlyPoint[]
  categories: CategoryDatum[]
  costBreakdown: CostBreakdownDatum[]
  depotBreakdown: DepotBreakdownDatum[]
  topProducts: TopProductDatum[]
  movements: MovementDatum[]
  aging: AgingDatum[]
  performance: PerformanceDatum[]
  stockSummary: {
    totalProducts: number
    totalValue: number
    lowStockCount: number
    outOfStockCount: number
    movements30d: number
    alerts: string[]
  }
}

const MONTHS_TO_SHOW = 6
const MOVEMENTS_DAYS = 7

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

function formatCurrencyMad(value: number, decimals = 0): string {
  return `${formatFr(value, decimals)} MAD`
}

function monthKey(dateString: string | null | undefined): string | null {
  if (!dateString) return null
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map((token) => Number.parseInt(token, 10))
  if (!Number.isFinite(year) || !Number.isFinite(month)) return key
  const date = new Date(year, month - 1, 1)
  return date.toLocaleDateString('fr-FR', { month: 'short' })
}

function buildMonthSequence(length: number): { key: string; start: Date }[] {
  const now = new Date()
  const sequence: { key: string; start: Date }[] = []
  for (let i = length - 1; i >= 0; i -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
    sequence.push({ key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, start: date })
  }
  return sequence
}

function buildDaySequence(length: number): { key: string; label: string }[] {
  const now = new Date()
  const sequence: { key: string; label: string }[] = []
  for (let i = length - 1; i >= 0; i -= 1) {
    const date = new Date(now)
    date.setDate(now.getDate() - i)
    sequence.push({
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString('fr-FR', { weekday: 'short' }),
    })
  }
  return sequence
}

function extractAlertThreshold(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const maybe = record.warning ?? record.min ?? record.value
    if (typeof maybe === 'number') return Number.isFinite(maybe) ? maybe : null
    if (typeof maybe === 'string') {
      const parsed = Number(maybe)
      return Number.isFinite(parsed) ? parsed : null
    }
  }
  return null
}

function computeDashboardData({
  sales,
  saleLines,
  products,
  arrivals,
  stock,
  transfers,
  cashMovements,
}: {
  sales: SalesRow[]
  saleLines: SaleLineRow[]
  products: ProductRow[]
  arrivals: ArrivalRow[]
  stock: InventoryStockRow[]
  transfers: TransferRow[]
  cashMovements: CashMovementRow[]
}): DashboardData {
  const monthSequence = buildMonthSequence(MONTHS_TO_SHOW)
  const monthMap = new Map<string, MonthlyPoint>()
  for (const entry of monthSequence) {
    monthMap.set(entry.key, {
      key: entry.key,
      label: monthLabel(entry.key),
      revenue: 0,
      expenses: 0,
      transactions: 0,
    })
  }

  const salesById = new Map<string, SalesRow>()
  for (const sale of sales) {
    salesById.set(sale.id, sale)
    const key = monthKey(sale.sale_date)
    if (!key) continue
    const month = monthMap.get(key)
    if (!month) continue
    month.revenue += safeNumber(sale.total_amount ?? sale.subtotal_amount)
    month.transactions += 1
  }

  for (const arrival of arrivals) {
    const key = monthKey(arrival.updated_at ?? arrival.created_at ?? undefined)
    if (!key) continue
    const month = monthMap.get(key)
    if (!month) continue
    const cost = safeNumber(arrival.total_cost)
    if (arrival.arrival_type === 'return') {
      month.expenses -= cost
    } else if (arrival.arrival_type === 'order') {
      if (arrival.arrival_stage === 'validated' || arrival.arrival_stage === 'received' || arrival.arrival_stage === 'restocked') {
        month.expenses += cost
      }
    }
  }

  for (const movement of cashMovements) {
    const key = monthKey(movement.created_at)
    if (!key) continue
    const month = monthMap.get(key)
    if (!month) continue
    const amount = safeNumber(movement.amount)
    if (movement.type === 'out') {
      month.expenses += amount
    } else if (movement.type === 'in') {
      month.expenses -= amount
    }
  }

  const monthlyPoints = monthSequence.map((entry) => monthMap.get(entry.key) ?? {
    key: entry.key,
    label: monthLabel(entry.key),
    revenue: 0,
    expenses: 0,
    transactions: 0,
  })

  const currentMonth = monthlyPoints[monthlyPoints.length - 1]
  const previousMonth = monthlyPoints[monthlyPoints.length - 2] ?? { revenue: 0, expenses: 0, transactions: 0 }
  const revenueChange = previousMonth.revenue > 0 ? ((currentMonth.revenue - previousMonth.revenue) / previousMonth.revenue) * 100 : currentMonth.revenue > 0 ? 100 : 0
  const expenseBaseline = previousMonth.expenses !== 0 ? previousMonth.expenses : currentMonth.expenses || 1
  const expenseChange = previousMonth.expenses !== 0 ? ((currentMonth.expenses - previousMonth.expenses) / expenseBaseline) * 100 : currentMonth.expenses > 0 ? 100 : 0
  const netProfit = currentMonth.revenue - currentMonth.expenses
  const averageTicket = currentMonth.transactions > 0 ? currentMonth.revenue / currentMonth.transactions : 0
  const profitMargin = currentMonth.revenue > 0 ? (netProfit / currentMonth.revenue) * 100 : 0

  const financialCards: DashboardData['financialCards'] = [
    {
      id: 'revenue',
      label: 'C.A',
      value: currentMonth.revenue,
      changePct: revenueChange,
      helper: 'vs mois précédent',
    },
    {
      id: 'expenses',
      label: 'Dépenses',
      value: currentMonth.expenses,
      changePct: expenseChange,
      helper: 'Charges opérationnelles',
    },
    {
      id: 'profit',
      label: 'Bénéfice Net',
      value: netProfit,
      changePct: profitMargin,
      helper: 'Marge nette',
    },
    {
      id: 'averageTicket',
      label: 'Panier Moyen',
      value: averageTicket,
      changePct: currentMonth.transactions,
      helper: `${currentMonth.transactions} transactions`,
    },
  ]

  const productCategoryMap = new Map<string, string>()
  for (const product of products) {
    if (!product.id) continue
    productCategoryMap.set(product.id, (product.category ?? '').trim() || 'Autres')
  }

  const categoryTotals = new Map<string, number>()
  const productTotals = new Map<string, number>()

  for (const line of saleLines) {
    const sale = salesById.get(line.sale_id)
    if (!sale) continue
    const key = monthKey(sale.sale_date)
    if (!key || !monthMap.has(key)) continue
    const amount = safeNumber(line.total_price ?? (safeNumber(line.quantity) * safeNumber(line.unit_price)))
    const category = line.pack_id ? 'Packs' : (line.product_id ? productCategoryMap.get(line.product_id) ?? 'Autres' : 'Autres')
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + amount)
    const productLabel = (line.product_name ?? '').trim() || 'Produit'
    productTotals.set(productLabel, (productTotals.get(productLabel) ?? 0) + amount)
  }

  const categories: CategoryDatum[] = Array.from(categoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, value]) => ({ label, value }))

  const topProducts: TopProductDatum[] = Array.from(productTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, value]) => ({ label, value }))

  const costBuckets: Record<string, number> = {
    Marchandises: 0,
    Transport: 0,
    Assurances: 0,
    Taxes: 0,
    Services: 0,
    Packaging: 0,
    Autres: 0,
  }

  for (const arrival of arrivals) {
    if (arrival.arrival_type === 'order' && !(arrival.arrival_stage === 'validated' || arrival.arrival_stage === 'received' || arrival.arrival_stage === 'restocked')) {
      continue
    }
    const supplier = safeNumber(arrival.cost_supplier_price)
    const transport = safeNumber(arrival.cost_internal_transport) + safeNumber(arrival.cost_forwarding_fees) + safeNumber(arrival.cost_maritime_transport)
    const insurance = safeNumber(arrival.cost_insurance)
    const taxes = safeNumber(arrival.cost_import_vat) + safeNumber(arrival.cost_customs_duties)
    const services = safeNumber(arrival.cost_lab_fees) + safeNumber(arrival.cost_documentation) + safeNumber(arrival.cost_bank_fees)
    const packaging = safeNumber(arrival.cost_packaging)
    const totalKnown = supplier + transport + insurance + taxes + services + packaging
    const total = safeNumber(arrival.total_cost)
    const other = Math.max(0, total - totalKnown)
    costBuckets.Marchandises += supplier
    costBuckets.Transport += transport
    costBuckets.Assurances += insurance
    costBuckets.Taxes += taxes
    costBuckets.Services += services
    costBuckets.Packaging += packaging
    costBuckets.Autres += other
  }

  const costBreakdown: CostBreakdownDatum[] = Object.entries(costBuckets)
    .filter(([, value]) => value > 0)
    .map(([label, value], index) => ({
      label,
      value,
      color: PIE_COLORS[index % PIE_COLORS.length],
    }))

  const depotTotals = new Map<string, number>()
  let totalInventoryValue = 0
  let lowStockCount = 0
  let outOfStockCount = 0
  const lowStockProducts: { name: string; deficit: number }[] = []
  const now = Date.now()

  for (const item of stock) {
    const totalQty = safeNumber(item.total_quantity)
    const salePrice = safeNumber(item.sale_price)
    totalInventoryValue += totalQty * salePrice
    const depotQuantities = (item.depot_quantities && typeof item.depot_quantities === 'object') ? item.depot_quantities as Record<string, unknown> : {}
    for (const [depot, qty] of Object.entries(depotQuantities)) {
      const quantity = safeNumber(qty)
      depotTotals.set(depot, (depotTotals.get(depot) ?? 0) + quantity)
    }
    const alerts = item.depot_alerts && typeof item.depot_alerts === 'object' ? item.depot_alerts as Record<string, unknown> : {}
    let aggregatedAlert = 0
    for (const value of Object.values(alerts)) {
      const threshold = extractAlertThreshold(value)
      if (threshold !== null) aggregatedAlert += threshold
    }
    if (aggregatedAlert > 0 && totalQty > 0 && totalQty < aggregatedAlert) {
      lowStockCount += 1
      lowStockProducts.push({ name: item.product_name ?? 'Produit', deficit: aggregatedAlert - totalQty })
    }
    if (totalQty <= 0 && Object.keys(depotQuantities).length > 0) {
      outOfStockCount += 1
      lowStockProducts.push({ name: item.product_name ?? 'Produit', deficit: aggregatedAlert || 1 })
    }
  }

  lowStockProducts.sort((a, b) => b.deficit - a.deficit)
  const alerts = lowStockProducts.slice(0, 3).map((entry) => entry.name)

  const depotBreakdown: DepotBreakdownDatum[] = Array.from(depotTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([depotId, quantity]) => ({ depotId, label: depotId, quantity }))

  const daySequence = buildDaySequence(MOVEMENTS_DAYS)
  const dayMap = new Map<string, MovementDatum>()
  for (const day of daySequence) {
    dayMap.set(day.key, { label: day.label, inbound: 0, outbound: 0, transfers: 0 })
  }

  for (const arrival of arrivals) {
    const key = (arrival.updated_at ?? arrival.created_at ?? '')?.slice(0, 10)
    if (!key) continue
    const bucket = dayMap.get(key)
    if (!bucket) continue
    const quantity = safeNumber(arrival.total_quantity)
    if (arrival.arrival_type === 'order') {
      bucket.inbound += quantity
    } else if (arrival.arrival_type === 'return') {
      bucket.outbound += quantity
    }
  }

  for (const transfer of transfers) {
    if (transfer.status !== 'completed') continue
    const key = transfer.created_at?.slice(0, 10)
    if (!key) continue
    const bucket = dayMap.get(key)
    if (!bucket) continue
    bucket.transfers += safeNumber(transfer.quantity)
  }

  const movements = daySequence.map((entry) => dayMap.get(entry.key) ?? { label: entry.label, inbound: 0, outbound: 0, transfers: 0 })
  const movements30d = arrivals.filter((arrival) => {
    const updated = new Date(arrival.updated_at ?? arrival.created_at ?? '')
    if (Number.isNaN(updated.getTime())) return false
    return now - updated.getTime() <= 30 * 24 * 60 * 60 * 1000
  }).length + transfers.filter((transfer) => {
    const created = new Date(transfer.created_at ?? '')
    if (Number.isNaN(created.getTime())) return false
    return now - created.getTime() <= 30 * 24 * 60 * 60 * 1000
  }).length

  const agingBuckets: AgingDatum[] = [
    { label: '0-7j', value: 0 },
    { label: '8-15j', value: 0 },
    { label: '16-30j', value: 0 },
    { label: '>30j', value: 0 },
  ]

  for (const sale of sales) {
    const saleDate = new Date(sale.sale_date)
    if (Number.isNaN(saleDate.getTime())) continue
    const diffDays = Math.floor((now - saleDate.getTime()) / (1000 * 60 * 60 * 24))
    const amount = safeNumber(sale.total_amount ?? sale.subtotal_amount)
    if (diffDays <= 7) agingBuckets[0].value += amount
    else if (diffDays <= 15) agingBuckets[1].value += amount
    else if (diffDays <= 30) agingBuckets[2].value += amount
    else agingBuckets[3].value += amount
  }

  const performance: PerformanceDatum[] = [
    {
      label: 'Taux de Stock Disponible',
      value: stock.length > 0 ? ((stock.length - outOfStockCount) / stock.length) * 100 : 0,
    },
    {
      label: 'Commandes Livrées',
      value: 100,
    },
    {
      label: 'Rentabilité',
      value: profitMargin,
    },
  ]

  return {
    financialCards,
    monthly: monthlyPoints,
    categories,
    costBreakdown,
    depotBreakdown,
    topProducts,
    movements,
    aging: agingBuckets,
    performance,
  stockSummary: {
    totalProducts: stock.length,
    totalValue: totalInventoryValue,
    lowStockCount,
    outOfStockCount,
      movements30d,
      alerts,
    },
  }
}

const PIE_COLORS = ['#4ade80', '#38bdf8', '#f97316', '#a855f7', '#facc15', '#fda4af', '#60a5fa']

export function DashboardWindow({ open, openSignal = 0, onClose }: DashboardWindowProps) {
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)
  const [status, setStatus] = useState<Status>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [data, setData] = useState<DashboardData | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const { scrollRef, trackRef, scrollMetrics, scrollbarActive, handleScroll, handleThumbPointerDown, handleTrackPointerEnter, handleTrackPointerLeave } = useMacScrollbar({ dependencies: [data, status] })

  useEffect(() => {
    if (!open) return
    let cancelled = false
    async function load() {
      setStatus('loading')
      setErrorMessage(null)
      try {
        const monthStart = new Date()
        monthStart.setMonth(monthStart.getMonth() - (MONTHS_TO_SHOW - 1))
        monthStart.setDate(1)
        const monthStartIso = monthStart.toISOString()

        const { data: salesRaw, error: salesError } = await supabase
          .from('sales')
          .select('id,total_amount,subtotal_amount,discount_amount,sale_date,depot_id,payment_method')
          .gte('sale_date', monthStartIso)
          .order('sale_date', { ascending: true })

        if (salesError) throw salesError
        const salesData = (salesRaw ?? []) as SalesRow[]
        const saleIds = salesData.map((sale) => sale.id).filter(Boolean)

        const [productsRes, arrivalsRes, stockRes, transfersRes, cashRes] = await Promise.all([
          supabase.from('products').select('id,name,shopify_name,category,price'),
          supabase
            .from('inventory_arrivals')
            .select('id,arrival_type,arrival_stage,total_cost,total_quantity,unit_cost,depot_quantities,created_at,updated_at,cost_supplier_price,cost_insurance,cost_import_vat,cost_lab_fees,cost_internal_transport,cost_documentation,cost_bank_fees,cost_customs_duties,cost_forwarding_fees,cost_maritime_transport,cost_packaging')
            .gte('created_at', monthStartIso),
          supabase
            .from('inventory_stock')
            .select('product_id,product_name,product_category,sale_price,depot_quantities,depot_alerts,total_quantity,total_cost,unit_cost'),
          supabase
            .from('inventory_transfers')
            .select('id,status,quantity,created_at')
            .gte('created_at', monthStartIso),
          supabase
            .from('cash_movements')
            .select('id,type,amount,created_at')
            .gte('created_at', monthStartIso),
        ])

        if (productsRes.error) throw productsRes.error
        if (arrivalsRes.error) throw arrivalsRes.error
        if (stockRes.error) throw stockRes.error
        if (transfersRes.error) throw transfersRes.error
        if (cashRes.error) throw cashRes.error

        let saleLines: SaleLineRow[] = []
        if (saleIds.length > 0) {
          const chunkSize = 99
          for (let idx = 0; idx < saleIds.length; idx += chunkSize) {
            const chunk = saleIds.slice(idx, idx + chunkSize)
            const { data: chunkData, error: chunkError } = await supabase
              .from('sale_lines')
              .select('sale_id,product_id,pack_id,total_price,quantity,unit_price,product_name')
              .in('sale_id', chunk)
            if (chunkError) throw chunkError
            if (chunkData) saleLines = saleLines.concat((chunkData as SaleLineRow[]))
          }
        }

        if (cancelled) return
        const dashboardData = computeDashboardData({
          sales: salesData,
          saleLines,
          products: (productsRes.data ?? []) as ProductRow[],
          arrivals: (arrivalsRes.data ?? []) as ArrivalRow[],
          stock: (stockRes.data ?? []) as InventoryStockRow[],
          transfers: (transfersRes.data ?? []) as TransferRow[],
          cashMovements: (cashRes.data ?? []) as CashMovementRow[],
        })
        setData(dashboardData)
        setStatus('success')
        bounceDockIcon('apps')
      } catch (err) {
        console.error('Dashboard data load failed', err)
        if (cancelled) return
        setErrorMessage('Impossible de charger les indicateurs pour le moment.')
        setStatus('error')
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [open, openSignal, reloadKey])

  useEffect(() => {
    if (!open) return
    setDockMinimized('apps', false)
    setDockOpen('apps', true)
  }, [open])

  useEffect(() => {
    if (open) {
      if (minimized) setRestoreKey((key) => key + 1)
      setMinimized(false)
    }
  }, [openSignal])

  useEffect(() => {
    return () => {
      setDockOpen('apps', false)
    }
  }, [])

  if (!open || minimized) return null
  if (typeof document === 'undefined') return null

  return createPortal(
    <MacWindow
      title="Accueil"
      dockId="apps"
      restoreSignal={restoreKey}
      centerVertically
      allowOverflow
      onClose={() => {
        setDockOpen('apps', false)
        setDockMinimized('apps', false)
        onClose()
      }}
      onMinimize={() => {
        setMinimized(true)
        setDockMinimized('apps', true)
      }}
      onFocus={() => setDockOpen('apps', true)}
    >
      <div className="relative flex h-full flex-col">
        {status === 'success' && data && (
          <>
            <aside className="hidden xl:block absolute -left-[280px] top-[-50px] w-[240px] z-20 pointer-events-auto">
              <div className="origin-right scale-[0.72]">
                <FinancialPanel cards={data.financialCards} />
              </div>
            </aside>
            <aside className="hidden xl:block absolute -right-[280px] top-[-20px] w-[240px] z-20 pointer-events-auto">
              <div className="origin-left scale-[0.72]">
                <StockPanel summary={data.stockSummary} />
              </div>
            </aside>
          </>
        )}
        <div className="relative flex-1 overflow-hidden px-6 pb-6 pt-1">
          <div
            ref={scrollRef}
            className="h-full overflow-y-auto pr-4"
            onScroll={handleScroll}
          >
            <div className="pb-10">
              {status === 'loading' && (
                <p className="py-10 text-center text-[12px] text-slate-500">
                  Chargement des indicateurs…
                </p>
              )}
              {status === 'error' && (
                <div className="rounded-[26px] border border-rose-200/70 bg-rose-50/80 px-6 py-10 text-center text-[12px] text-rose-600 shadow-[0_12px_30px_rgba(244,63,94,0.12)]">
                  {errorMessage}
                  <button
                    type="button"
                    className="mt-4 inline-flex items-center gap-1 rounded-full bg-rose-500 px-4 py-2 text-[12px] font-medium text-white shadow-sm transition hover:bg-rose-600"
                    onClick={() => {
                      setStatus('loading')
                      setReloadKey((key) => key + 1)
                    }}
                  >
                    <span className="msr msr-thin text-[14px]">refresh</span>
                    Réessayer
                  </button>
                </div>
              )}
              {status === 'success' && data && (
                <div className="space-y-6">
                  <div className="space-y-6 xl:hidden">
                    <FinancialPanel cards={data.financialCards} />
                    <StockPanel summary={data.stockSummary} />
                  </div>
                  <section className="grid gap-6 lg:grid-cols-2">
                    <GlassCard
                      title="Chiffre d'Affaires vs Dépenses"
                      subtitle="Six derniers mois"
                    >
                      <RevenueAreaChart data={data.monthly} />
                    </GlassCard>
                    <GlassCard title="Ventes par Catégorie" subtitle="Top 6 catégories">
                      <CategoryBarChart data={data.categories} />
                    </GlassCard>
                  </section>
                  <section className="grid gap-6 xl:grid-cols-3">
                    <GlassCard title="Dépenses" subtitle="Répartition des coûts">
                      <CostPieChart data={data.costBreakdown} />
                    </GlassCard>
                    <GlassCard title="Évolution des Stocks" subtitle="7 derniers jours">
                      <StockLineChart data={data.movements} />
                    </GlassCard>
                    <GlassCard title="Dépôts" subtitle="Quantités disponibles">
                      <DepotBarChart data={data.depotBreakdown} />
                    </GlassCard>
                  </section>
                  <section className="grid gap-6 xl:grid-cols-3">
                    <GlassCard title="Top Produits" subtitle="Par chiffre d'affaires">
                      <TopProductsChart data={data.topProducts} />
                    </GlassCard>
                    <GlassCard title="Mouvements de Stock" subtitle="Entrées / Retours / Transferts">
                      <MovementBarChart data={data.movements} />
                    </GlassCard>
                    <GlassCard title="Insights" subtitle="Alertes & Performance">
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-[12px] font-semibold text-slate-600 mb-1">Alertes Importantes</h3>
                          {data.stockSummary.alerts.length === 0 ? (
                            <p className="text-[11px] text-emerald-600">Tout fonctionne parfaitement!</p>
                          ) : (
                            <ul className="space-y-1 text-[11px] text-rose-600">
                              {data.stockSummary.alerts.map((alert) => (
                                <li key={alert} className="flex items-center gap-1">
                                  <span className="msr msr-thin text-[14px]">error</span>
                                  {alert}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <h3 className="text-[12px] font-semibold text-slate-600 mb-2">Performance Globale</h3>
                          <div className="space-y-2">
                            {data.performance.map((metric) => (
                              <div key={metric.label}>
                                <div className="flex justify-between text-[11px] text-slate-500">
                                  <span>{metric.label}</span>
                                  <span className="font-medium text-slate-700">{formatFr(metric.value, 1)}%</span>
                                </div>
                                <div className="mt-1 h-2 rounded-full bg-slate-200/70">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-500"
                                    style={{ width: `${Math.max(0, Math.min(100, metric.value))}%` }}
                                  ></div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </GlassCard>
                  </section>
                  <section className="grid gap-6">
                    <GlassCard title="Âge des Créances" subtitle="Montants par tranche">
                      <AgingBarChart data={data.aging} />
                    </GlassCard>
                  </section>
                </div>
              )}
            </div>
          </div>
          {scrollMetrics.canScroll && (
            <div
              ref={trackRef}
              onPointerEnter={handleTrackPointerEnter}
              onPointerLeave={handleTrackPointerLeave}
              className={`absolute right-0 top-0 bottom-0 w-3 transition-opacity ${scrollbarActive ? 'opacity-100' : 'opacity-0'}`}
            >
              <div
                role="presentation"
                className="mx-auto w-[6px] rounded-full bg-slate-300/60"
                style={{ height: `${scrollMetrics.thumbHeight}px`, transform: `translateY(${scrollMetrics.thumbTop}px)` }}
                onPointerDown={handleThumbPointerDown}
              ></div>
            </div>
          )}
        </div>
      </div>
    </MacWindow>,
    document.body
  )
}

type FinancialPanelProps = {
  cards: DashboardData['financialCards']
  className?: string
}

function FinancialPanel({ cards, className }: FinancialPanelProps) {
  const baseClass =
    'rounded-[26px] border border-white/70 bg-white/85 p-5 shadow-[0_12px_30px_rgba(15,23,42,0.08)]'
  const panelClass = className ? `${baseClass} ${className}` : baseClass
  return (
    <section className={panelClass}>
      <div className="mb-4 flex items-center gap-2 text-[12px] font-semibold text-emerald-600">
        <span className="msr msr-thin text-[16px]">paid</span>
        Vue Financière
      </div>
      <div className="space-y-3">
        {cards.map((card) => (
          <div
            key={card.id}
            className="rounded-[20px] border border-black/5 bg-gradient-to-br from-white/95 to-white/70 px-4 py-4 shadow-[0_8px_18px_rgba(15,23,42,0.06)]"
          >
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{card.label}</span>
              {card.id === 'revenue' && <span className="msr msr-thin text-[16px] text-emerald-500">trending_up</span>}
              {card.id === 'expenses' && <span className="msr msr-thin text-[16px] text-rose-500">trending_down</span>}
              {card.id === 'profit' && <span className="msr msr-thin text-[16px] text-sky-500">stacked_line_chart</span>}
              {card.id === 'averageTicket' && <span className="msr msr-thin text-[16px] text-indigo-500">shopping_cart</span>}
            </div>
            <div className="mt-2 text-[18px] font-semibold text-slate-900">
              {formatCurrencyMad(card.value, card.id === 'averageTicket' ? 2 : 0)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {card.id === 'averageTicket'
                ? card.helper
                : `${card.changePct >= 0 ? '+' : ''}${formatFr(card.changePct, 1)}% ${card.helper}`}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

type StockPanelProps = {
  summary: DashboardData['stockSummary']
  className?: string
}

function StockPanel({ summary, className }: StockPanelProps) {
  const baseClass =
    'rounded-[26px] border border-white/70 bg-white/85 p-5 shadow-[0_12px_30px_rgba(15,23,42,0.08)]'
  const panelClass = className ? `${baseClass} ${className}` : baseClass
  return (
    <section className={panelClass}>
      <div className="mb-4 flex items-center gap-2 text-[12px] font-semibold text-slate-600">
        <span className="msr msr-thin text-[16px]">inventory_2</span>
        Stocks
      </div>
      <div className="space-y-3">
        <MetricCard
          icon="category"
          title="Produits Total"
          value={summary.totalProducts}
          helper={`Valeur: ${formatCurrencyMad(summary.totalValue, 0)}`}
          tone="sky"
        />
        <MetricCard
          icon="warning"
          title="Stock Faible"
          value={summary.lowStockCount}
          helper="À réapprovisionner"
          tone="amber"
        />
        <MetricCard
          icon="error"
          title="Ruptures"
          value={summary.outOfStockCount}
          helper="Action immédiate"
          tone="rose"
        />
        <MetricCard
          icon="sync_alt"
          title="Mouvements"
          value={summary.movements30d}
          helper="Activité récente (30j)"
          tone="emerald"
        />
      </div>
    </section>
  )
}

type GlassCardProps = {
  title: string
  subtitle?: string
  children: ReactNode
}

function GlassCard({ title, subtitle, children }: GlassCardProps) {
  return (
    <div className="rounded-[26px] border border-white/70 bg-white/85 p-6 shadow-[0_12px_30px_rgba(15,23,42,0.08)]">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[13px] font-semibold text-slate-700">{title}</h2>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </div>
  )
}

type MetricCardProps = {
  icon: string
  title: string
  value: number
  helper: string
  tone: 'sky' | 'amber' | 'rose' | 'emerald'
}

const TONE_CLASSES: Record<MetricCardProps['tone'], { icon: string; accent: string }> = {
  sky: { icon: 'text-sky-500', accent: 'text-slate-900' },
  amber: { icon: 'text-amber-500', accent: 'text-slate-900' },
  rose: { icon: 'text-rose-500', accent: 'text-slate-900' },
  emerald: { icon: 'text-emerald-500', accent: 'text-slate-900' },
}

function MetricCard({ icon, title, value, helper, tone }: MetricCardProps) {
  const toneClasses = TONE_CLASSES[tone]
  return (
    <div className="rounded-[20px] border border-black/5 bg-gradient-to-br from-white/95 to-white/70 px-4 py-4 shadow-[0_8px_18px_rgba(15,23,42,0.06)]">
      <div className="flex items-center justify-between">
        <div className={`msr msr-thin text-[18px] ${toneClasses.icon}`}>{icon}</div>
        <span className="text-[11px] font-medium text-slate-500">{title}</span>
      </div>
      <div className={`mt-2 text-[17px] font-semibold ${toneClasses.accent}`}>{formatFr(value, 0)}</div>
      <div className="text-[11px] text-slate-500">{helper}</div>
    </div>
  )
}

function RevenueAreaChart({ data }: { data: MonthlyPoint[] }) {
  if (!data.length) {
    return <EmptyState message="Aucune donnée disponible" />
  }
  const maxValue = Math.max(...data.map((point) => Math.max(point.revenue, point.expenses)), 1)
  const width = Math.max(1, data.length - 1) * 80
  const height = 160
  const pointsRevenue = data.map((point, index) => {
    const x = index * 80
    const y = height - (point.revenue / maxValue) * (height - 20)
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
  })
  const areaRevenue = `${pointsRevenue.join(' ')} L ${(data.length - 1) * 80} ${height} L 0 ${height} Z`
  const pointsExpenses = data.map((point, index) => {
    const x = index * 80
    const y = height - (point.expenses / maxValue) * (height - 20)
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
  })
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="revenue-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.05} />
          </linearGradient>
          <linearGradient id="expenses-gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#facc15" stopOpacity={0.45} />
            <stop offset="100%" stopColor="#facc15" stopOpacity={0.05} />
          </linearGradient>
        </defs>
        <path d={areaRevenue} fill="url(#revenue-gradient)" stroke="#38bdf8" strokeWidth="2.2" strokeLinejoin="round" />
        <path d={pointsExpenses.join(' ')} fill="none" stroke="#facc15" strokeWidth="2.2" strokeDasharray="6 4" />
      </svg>
      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
        {data.map((point) => (
          <span key={point.key} className="flex-1 text-center capitalize">
            {point.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function CategoryBarChart({ data }: { data: CategoryDatum[] }) {
  if (!data.length) return <EmptyState message="Aucune vente sur la période" />
  const maxValue = Math.max(...data.map((item) => item.value), 1)
  return (
    <div className="space-y-3">
      {data.map((item) => (
        <div key={item.label}>
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>{item.label}</span>
            <span className="font-medium text-slate-700">{formatCurrencyMad(item.value, 0)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-200/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-500"
              style={{ width: `${(item.value / maxValue) * 100}%` }}
            ></div>
          </div>
        </div>
      ))}
    </div>
  )
}

function CostPieChart({ data }: { data: CostBreakdownDatum[] }) {
  if (!data.length) return <EmptyState message="Aucune dépense enregistrée" />
  const total = data.reduce((sum, item) => sum + item.value, 0)
  let currentAngle = 0
  const slices = data.map((item) => {
    const angle = (item.value / total) * 360
    const startAngle = currentAngle
    currentAngle += angle
    const largeArc = angle > 180 ? 1 : 0
    const endAngleRad = (currentAngle * Math.PI) / 180
    const startAngleRad = (startAngle * Math.PI) / 180
    const x1 = 50 + 45 * Math.cos(startAngleRad)
    const y1 = 50 + 45 * Math.sin(startAngleRad)
    const x2 = 50 + 45 * Math.cos(endAngleRad)
    const y2 = 50 + 45 * Math.sin(endAngleRad)
    const pathData = `M50 50 L ${x1} ${y1} A45 45 0 ${largeArc} 1 ${x2} ${y2} Z`
    return { item, pathData }
  })
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 100 100" className="h-32 w-32 flex-shrink-0">
        {slices.map(({ item, pathData }) => (
          <path key={item.label} d={pathData} fill={item.color} opacity={0.9} stroke="#fff" strokeWidth="0.6" />
        ))}
      </svg>
      <div className="space-y-2 text-[9.5px]">
        {data.map((item) => {
          const percent = formatFr((item.value / total) * 100, 1)
          return (
            <div
              key={item.label}
              className="flex items-center gap-2"
              title={`${percent}%`}
              aria-label={`${item.label}: ${percent} pour cent`}
            >
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="text-slate-600">{item.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function DepotBarChart({ data }: { data: DepotBreakdownDatum[] }) {
  if (!data.length) return <EmptyState message="Aucun stock disponible" />
  const maxValue = Math.max(...data.map((item) => item.quantity), 1)
  return (
    <div className="space-y-2 text-[11px]">
      {data.map((item) => (
        <div key={item.depotId} className="flex items-center gap-3">
          <span className="w-16 text-slate-500 capitalize">{item.label}</span>
          <div className="flex-1 h-2 rounded-full bg-slate-200/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-indigo-600"
              style={{ width: `${(item.quantity / maxValue) * 100}%` }}
            ></div>
          </div>
          <span className="w-16 text-right font-medium text-slate-700">{formatFr(item.quantity, 0)}</span>
        </div>
      ))}
    </div>
  )
}

function StockLineChart({ data }: { data: MovementDatum[] }) {
  if (!data.length) return <EmptyState message="Aucune activité récente" />
  const maxValue = Math.max(...data.map((item) => Math.max(item.inbound, item.outbound, item.transfers)), 1)
  return (
    <div>
      <svg viewBox={`0 0 ${Math.max(1, data.length - 1) * 80} 120`} className="h-40 w-full" preserveAspectRatio="none">
        <polyline
          fill="none"
          stroke="#22c55e"
          strokeWidth="2.2"
          points={data.map((item, index) => `${index * 80},${110 - (item.inbound / maxValue) * 100}`).join(' ')}
        />
        <polyline
          fill="none"
          stroke="#f97316"
          strokeWidth="2.2"
          strokeDasharray="5 4"
          points={data.map((item, index) => `${index * 80},${110 - (item.outbound / maxValue) * 100}`).join(' ')}
        />
        <polyline
          fill="none"
          stroke="#3b82f6"
          strokeWidth="2.2"
          strokeDasharray="2 4"
          points={data.map((item, index) => `${index * 80},${110 - (item.transfers / maxValue) * 100}`).join(' ')}
        />
      </svg>
      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
        {data.map((item) => (
          <span key={item.label} className="flex-1 text-center capitalize">
            {item.label}
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500">
        <LegendDot color="#22c55e" label="Entrées" />
        <LegendDot color="#f97316" label="Retours" />
        <LegendDot color="#3b82f6" label="Transferts" />
      </div>
    </div>
  )
}

function TopProductsChart({ data }: { data: TopProductDatum[] }) {
  if (!data.length) return <EmptyState message="Aucune vente de produit" />
  const maxValue = Math.max(...data.map((item) => item.value), 1)
  return (
    <div className="space-y-3">
      {data.map((item) => (
        <div key={item.label}>
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>{item.label}</span>
            <span className="font-medium text-slate-700">{formatCurrencyMad(item.value, 0)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-200/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-purple-400 to-purple-600"
              style={{ width: `${(item.value / maxValue) * 100}%` }}
            ></div>
          </div>
        </div>
      ))}
    </div>
  )
}

function MovementBarChart({ data }: { data: MovementDatum[] }) {
  if (!data.length) return <EmptyState message="Aucun mouvement détecté" />
  const maxValue = Math.max(...data.map((item) => Math.max(item.inbound, item.outbound, item.transfers)), 1)
  const barWidth = 16
  const gap = 12
  const chartWidth = data.length * (barWidth * 3 + gap)
  return (
    <div>
      <svg viewBox={`0 0 ${chartWidth} 120`} className="h-36 w-full" preserveAspectRatio="none">
        {data.map((item, index) => {
          const baseX = index * (barWidth * 3 + gap)
          return (
            <g key={item.label}>
              <rect x={baseX} y={110 - (item.inbound / maxValue) * 100} width={barWidth} height={(item.inbound / maxValue) * 100} fill="#22c55e" rx={3} />
              <rect x={baseX + barWidth + 4} y={110 - (item.outbound / maxValue) * 100} width={barWidth} height={(item.outbound / maxValue) * 100} fill="#f97316" rx={3} />
              <rect x={baseX + (barWidth + 4) * 2} y={110 - (item.transfers / maxValue) * 100} width={barWidth} height={(item.transfers / maxValue) * 100} fill="#3b82f6" rx={3} />
            </g>
          )
        })}
      </svg>
      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
        {data.map((item) => (
          <span key={item.label} className="flex-1 text-center capitalize">
            {item.label}
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500">
        <LegendDot color="#22c55e" label="Entrées" />
        <LegendDot color="#f97316" label="Retours" />
        <LegendDot color="#3b82f6" label="Transferts" />
      </div>
    </div>
  )
}

function AgingBarChart({ data }: { data: AgingDatum[] }) {
  if (!data.length) return <EmptyState message="Aucune créance" />
  const maxValue = Math.max(...data.map((item) => item.value), 1)
  return (
    <div className="space-y-3">
      {data.map((item) => (
        <div key={item.label}>
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>{item.label}</span>
            <span className="font-medium text-slate-700">{formatCurrencyMad(item.value, 0)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-200/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500"
              style={{ width: `${(item.value / maxValue) * 100}%` }}
            ></div>
          </div>
        </div>
      ))}
    </div>
  )
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-[18px] border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-[11px] text-slate-500">
      {message}
    </div>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }}></span>
      {label}
    </span>
  )
}
