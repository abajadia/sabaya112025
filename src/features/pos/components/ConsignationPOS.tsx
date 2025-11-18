import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Contact, Product, ConsignmentAllocation, DepotId } from '@/shared/pos/types'
import { ContactSelector } from './ContactSelector'
import { ProductList } from './ProductList'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

const CONSIGNATION_DEPOTS: DepotId[] = ['sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan']
const CONSIGNATION_SOURCE_DEPOT: DepotId = 'consignations'

type ConsignmentProductRow = Product & {
  assignedStock: number
  lastSavedAssigned: number
  actualStock: number
  soldQuantity: number
  sourceDepot: DepotId
  allocationId?: string
  savingAllocation: boolean
  consignationStock: number
  lastInventoryAt?: string | null
  discountPct: number
}

type PartnerStockSummaryRow = {
  id: string
  name: string
  image?: string
  price?: number
  cost?: number
  quantity: number
  lastInventoryAt?: string | null
}

type PartnerStockSummary = {
  partner: Contact
  totals: { quantity: number; references: number; value: number }
  rows: PartnerStockSummaryRow[]
}

type ConsignationPOSProps = {
  onPartnerStockChange?: (summary: PartnerStockSummary | null) => void
}

const sanitizeQuantity = (value: number): number => {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.round(value))
}

const formatInventoryDate = (value?: string | null): string => {
  if (!value) return 'Jamais déclaré'
  try {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return 'Jamais déclaré'
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(date)
  } catch {
    return 'Jamais déclaré'
  }
}

const getConsignationStock = (value: unknown): number => {
  if (!value) return 0
  let payload: Record<string, unknown> | null = null
  if (typeof value === 'string') {
    try {
      payload = JSON.parse(value)
    } catch {
      payload = null
    }
  } else if (typeof value === 'object') {
    payload = value as Record<string, unknown>
  }

  if (!payload) return 0
  const raw = payload[CONSIGNATION_SOURCE_DEPOT] ?? payload['consignations']
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return 0
  return sanitizeQuantity(parsed)
}

export function ConsignationPOS({ onPartnerStockChange }: ConsignationPOSProps = {}) {
  const [selectedPartner, setSelectedPartner] = useState<Contact | null>(null)
  const [products, setProducts] = useState<ConsignmentProductRow[]>([])
  const [loading, setLoading] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [activeMode, setActiveMode] = useState<'loan' | 'inventory'>('loan')
  const [loanSearchTerm, setLoanSearchTerm] = useState('')
  const [inventorySearchTerm, setInventorySearchTerm] = useState('')
  const [loanFeedback, setLoanFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'transfer' | 'other'>('cash')
  const [paidAmount, setPaidAmount] = useState(0)
  const [contactKpis, setContactKpis] = useState({
    monthlyRevenue: 0,
    monthlyAverage: 0,
    outstanding: 0,
    loading: false,
  })

  const fetchProducts = useCallback(
    async (partnerId: string) => {
      setLoading(true)
      try {
        const [productsResponse, allocationsResponse, stockResponse] = await Promise.all([
          supabase.from('products').select('*').order('name'),
          supabase
            .from('consignment_allocations')
            .select<'id, product_id, assigned_quantity, source_depot, last_inventory_at'>(
              'id, product_id, assigned_quantity, source_depot, last_inventory_at'
            )
            .eq('contact_id', partnerId),
          supabase.from('inventory_stock').select('product_id, depot_quantities'),
        ])

        if (productsResponse.error) throw productsResponse.error
        if (allocationsResponse.error) throw allocationsResponse.error
        if (stockResponse.error) throw stockResponse.error

        const consignationStockMap = new Map<string, number>()
        ;(stockResponse.data ?? []).forEach((entry: any) => {
          const productId = typeof entry?.product_id === 'string' ? entry.product_id : null
          if (!productId) return
          consignationStockMap.set(productId, getConsignationStock(entry?.depot_quantities))
        })

        const allocationMap = new Map<string, ConsignmentAllocation>()
        ;(allocationsResponse.data ?? []).forEach((allocation) => {
          allocationMap.set(allocation.product_id, allocation as ConsignmentAllocation)
        })

        const rows: ConsignmentProductRow[] = (productsResponse.data ?? []).map((product) => {
          const allocation = allocationMap.get(product.id)
          const assigned = sanitizeQuantity(Number(allocation?.assigned_quantity ?? 0))
          const consignationStock = consignationStockMap.get(product.id) ?? 0
          return {
            ...product,
            assignedStock: assigned,
            lastSavedAssigned: assigned,
            actualStock: assigned,
            soldQuantity: 0,
            sourceDepot: CONSIGNATION_SOURCE_DEPOT,
            allocationId: allocation?.id,
            savingAllocation: false,
            consignationStock,
            lastInventoryAt: allocation?.last_inventory_at ?? null,
            discountPct: 0,
          }
        })

        setProducts(rows)
      } catch (error) {
        console.error('Error fetching consignment products:', error)
        setProducts([])
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    if (!selectedPartner) {
      setProducts([])
      setLoanSearchTerm('')
      setInventorySearchTerm('')
      setActiveMode('loan')
      setLoanFeedback(null)
      setPaidAmount(0)
      setPaymentMethod('cash')
      return
    }
    setActiveMode('loan')
    setLoanSearchTerm('')
    setInventorySearchTerm('')
    setLoanFeedback(null)
    void fetchProducts(selectedPartner.id)
  }, [selectedPartner, fetchProducts])

  function handleActualStockChange(productId: string, value: number) {
    const sanitized = sanitizeQuantity(value)
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p
        const soldQuantity = Math.max(0, p.lastSavedAssigned - sanitized)
        return { ...p, actualStock: sanitized, soldQuantity }
      })
    )
  }

  function handleAssignedStockChange(productId: string, value: number) {
    const sanitized = sanitizeQuantity(value)
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p
        return { ...p, assignedStock: sanitized }
      })
    )
  }

  function handleDiscountChange(productId: string, value: number) {
    const sanitized = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== productId) return p
        return { ...p, discountPct: sanitized }
      })
    )
  }

  const handlePaidAmountChange = (value: number) => {
    if (!Number.isFinite(value)) {
      setPaidAmount(0)
      return
    }
    setPaidAmount(Math.max(0, value))
  }

  const allocationMap = useMemo(() => {
    const map = new Map<string, ConsignmentProductRow>()
    products.forEach((row) => {
      map.set(row.id, row)
    })
    return map
  }, [products])

  async function handleLoanFromCatalog(product: Product, quantity: number) {
    if (!selectedPartner) {
      setLoanFeedback({
        type: 'error',
        message: 'Sélectionnez un partenaire consignation avant de prêter des produits.',
      })
      return
    }

    let workingRow = allocationMap.get(product.id)

    const consignationStock = sanitizeQuantity(
      Number(
        product.stock?.depots?.[CONSIGNATION_SOURCE_DEPOT] ??
          product.stock?.depots?.['consignations'] ??
          workingRow?.consignationStock ??
          0
      )
    )

    if (!workingRow) {
      const fallbackRow: ConsignmentProductRow = {
        ...product,
        assignedStock: 0,
        lastSavedAssigned: 0,
        actualStock: 0,
        soldQuantity: 0,
        sourceDepot: CONSIGNATION_SOURCE_DEPOT,
        allocationId: undefined,
        savingAllocation: false,
        consignationStock,
        lastInventoryAt: null,
        discountPct: 0,
      }
      workingRow = fallbackRow
      setProducts((prev) => {
        if (prev.some((p) => p.id === fallbackRow.id)) return prev
        return [...prev, fallbackRow]
      })
      setLoanFeedback(null)
    } else if (workingRow.consignationStock !== consignationStock) {
      const updatedRow = { ...workingRow, consignationStock }
      workingRow = updatedRow
      setProducts((prev) => prev.map((p) => (p.id === updatedRow.id ? updatedRow : p)))
    }

    const sanitizedLoan = sanitizeQuantity(quantity)
    if (sanitizedLoan <= 0) {
      setLoanFeedback({ type: 'error', message: 'Indiquez une quantité à prêter supérieure à 0.' })
      return
    }

    if (sanitizedLoan > consignationStock) {
      setLoanFeedback({
        type: 'error',
        message: 'Stock consignation insuffisant pour cette quantité.',
      })
      return
    }

    const targetQuantity = workingRow.lastSavedAssigned + sanitizedLoan
    await persistAssignedStock(workingRow, targetQuantity)
    setLoanFeedback({
      type: 'success',
      message: `${formatFr(sanitizedLoan, 0)} unité${sanitizedLoan > 1 ? 's' : ''} prêtée(s) à ${
        selectedPartner.full_name
      }.`,
    })
  }

  const inventoryRows = useMemo(
    () =>
      products.filter(
        (p) =>
          p.lastSavedAssigned > 0 ||
          p.actualStock > 0 ||
          p.assignedStock > 0 ||
          p.soldQuantity > 0
      ),
    [products]
  )

  const filteredInventoryRows = useMemo(() => {
    const term = inventorySearchTerm.trim().toLowerCase()
    if (!term) return inventoryRows
    return inventoryRows.filter((product) => {
      const name = product.name?.toLowerCase() ?? ''
      const category = product.category?.toLowerCase() ?? ''
      return name.includes(term) || category.includes(term)
    })
  }, [inventoryRows, inventorySearchTerm])

  const partnerStockRows = useMemo(() => {
    return products
      .filter((p) => p.lastSavedAssigned > 0)
      .sort((a, b) => b.lastSavedAssigned - a.lastSavedAssigned)
  }, [products])

  const partnerStockTotals = useMemo(() => {
    return {
      quantity: partnerStockRows.reduce((sum, row) => sum + row.lastSavedAssigned, 0),
      references: partnerStockRows.length,
      value: partnerStockRows.reduce(
        (sum, row) => sum + row.lastSavedAssigned * (row.cost ?? row.price ?? 0),
        0
      ),
    }
  }, [partnerStockRows])

  const partnerStockSummary = useMemo<PartnerStockSummary | null>(() => {
    if (!selectedPartner) return null
    return {
      partner: selectedPartner,
      totals: partnerStockTotals,
      rows: partnerStockRows.map((row) => ({
        id: row.id,
        name: row.name,
        image: row.image,
        price: row.price,
        cost: row.cost,
        quantity: row.lastSavedAssigned,
        lastInventoryAt: row.lastInventoryAt ?? null,
      })),
    }
  }, [selectedPartner, partnerStockRows, partnerStockTotals])

  useEffect(() => {
    onPartnerStockChange?.(partnerStockSummary)
  }, [partnerStockSummary, onPartnerStockChange])

  useEffect(() => {
    if (!selectedPartner) {
      setContactKpis({ monthlyRevenue: 0, monthlyAverage: 0, outstanding: 0, loading: false })
      return
    }

    let cancelled = false
    const fetchKpis = async () => {
      setContactKpis((prev) => ({ ...prev, loading: true }))
      try {
        const now = new Date()
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
        const historyStart = new Date(now.getFullYear(), now.getMonth() - 5, 1)

        const [monthSalesResult, historySalesResult, outstandingResult] = await Promise.all([
          supabase
            .from('sales')
            .select('total_amount, amount_paid')
            .eq('contact_id', selectedPartner.id)
            .gte('sale_date', monthStart.toISOString()),
          supabase
            .from('sales')
            .select('total_amount, sale_date')
            .eq('contact_id', selectedPartner.id)
            .gte('sale_date', historyStart.toISOString()),
          supabase
            .from('sales')
            .select('sum_total:total_amount.sum(), sum_paid:amount_paid.sum()')
            .eq('contact_id', selectedPartner.id)
            .maybeSingle(),
        ])

        let monthlyRevenue = 0
        if (monthSalesResult.data) {
          monthlyRevenue = monthSalesResult.data.reduce(
            (sum, sale) => sum + (sale.total_amount || 0),
            0
          )
        }

        let monthlyAverage = 0
        if (historySalesResult.data && historySalesResult.data.length > 0) {
          const buckets = new Map<string, number>()
          historySalesResult.data.forEach((sale) => {
            if (!sale.sale_date) return
            const key = sale.sale_date.slice(0, 7)
            buckets.set(key, (buckets.get(key) || 0) + (sale.total_amount || 0))
          })
          const totals = Array.from(buckets.values())
          if (totals.length > 0) {
            monthlyAverage = totals.reduce((sum, value) => sum + value, 0) / totals.length
          }
        }

        let outstanding = 0
        if (outstandingResult.data) {
          const total = Number(outstandingResult.data.sum_total ?? 0)
          const paid = Number(outstandingResult.data.sum_paid ?? 0)
          outstanding = Math.max(0, total - paid)
        } else if (outstandingResult.error) {
          const fallback = await supabase
            .from('sales')
            .select('total_amount, amount_paid')
            .eq('contact_id', selectedPartner.id)
          if (!fallback.error && fallback.data) {
            const totals = fallback.data.reduce(
              (acc, sale) => {
                acc.total += sale.total_amount || 0
                acc.paid += sale.amount_paid || 0
                return acc
              },
              { total: 0, paid: 0 }
            )
            outstanding = Math.max(0, totals.total - totals.paid)
          }
        }

        if (!cancelled) {
          setContactKpis({
            monthlyRevenue,
            monthlyAverage,
            outstanding,
            loading: false,
          })
        }
      } catch (error) {
        console.error('Error fetching contact KPIs:', error)
        if (!cancelled) {
          setContactKpis({ monthlyRevenue: 0, monthlyAverage: 0, outstanding: 0, loading: false })
        }
      }
    }

    fetchKpis()

    return () => {
      cancelled = true
    }
  }, [selectedPartner])



  const persistAssignedStock = useCallback(
    async (row: ConsignmentProductRow, targetAssigned?: number) => {
      if (!selectedPartner) return

      const targetValue = targetAssigned ?? row.assignedStock
      const sanitized = sanitizeQuantity(targetValue)
      if (sanitized === row.lastSavedAssigned) {
        if (sanitized !== row.assignedStock) {
          setProducts((prev) =>
            prev.map((p) => (p.id === row.id ? { ...p, assignedStock: sanitized } : p))
          )
        }
        return
      }

      setProducts((prev) =>
        prev.map((p) =>
          p.id === row.id ? { ...p, assignedStock: sanitized, savingAllocation: true } : p
        )
      )

      try {
        const { data, error } = await supabase.rpc('set_consignment_allocation', {
          p_contact_id: selectedPartner.id,
          p_product_id: row.id,
          p_quantity: sanitized,
          p_source_depot: CONSIGNATION_SOURCE_DEPOT,
        })

        if (error) throw error

        const savedRow =
          (Array.isArray(data) && data.length > 0 ? data[0] : data) as
            | (ConsignmentAllocation & { assigned_quantity: number })
            | null

        const savedQuantity = sanitizeQuantity(Number(savedRow?.assigned_quantity ?? sanitized))
        const savedDepot = CONSIGNATION_SOURCE_DEPOT

        setProducts((prev) =>
          prev.map((p) => {
            if (p.id !== row.id) return p
            const delta = savedQuantity - p.lastSavedAssigned
            const shouldSyncActual = p.actualStock === p.lastSavedAssigned
            const nextActualStock = shouldSyncActual ? savedQuantity : p.actualStock
            return {
              ...p,
              assignedStock: savedQuantity,
              lastSavedAssigned: savedQuantity,
              sourceDepot: savedDepot,
              allocationId: savedRow?.id ?? p.allocationId,
              savingAllocation: false,
              actualStock: nextActualStock,
              soldQuantity: Math.max(0, savedQuantity - nextActualStock),
              consignationStock:
                delta === 0
                  ? p.consignationStock
                  : delta > 0
                  ? Math.max(0, p.consignationStock - delta)
                  : p.consignationStock + Math.abs(delta),
              lastInventoryAt: savedRow?.last_inventory_at ?? p.lastInventoryAt,
            }
          })
        )
      } catch (error) {
        console.error('Error saving consignment allocation', error)
        alert("Erreur lors de l'enregistrement du stock attribué.")
        setProducts((prev) =>
          prev.map((p) => {
            if (p.id !== row.id) return p
            const fallback = sanitizeQuantity(p.lastSavedAssigned)
            return {
              ...p,
              assignedStock: fallback,
              savingAllocation: false,
              soldQuantity: Math.max(0, fallback - p.actualStock),
            }
          })
        )
      }
    },
    [selectedPartner]
  )

  async function handleSubmitDeclaration() {
    if (!selectedPartner) {
      alert('Veuillez sélectionner un partenaire')
      return
    }

    if (products.some((p) => p.savingAllocation || p.assignedStock !== p.lastSavedAssigned)) {
      alert('Veuillez enregistrer toutes les allocations de stock avant de valider l’inventaire.')
      return
    }

    const snapshot = inventoryRows.map((p) => ({
      product: p,
      assigned: sanitizeQuantity(p.lastSavedAssigned),
      actual: sanitizeQuantity(p.actualStock),
      sold: Math.max(0, sanitizeQuantity(p.lastSavedAssigned) - sanitizeQuantity(p.actualStock)),
    }))

    const soldProducts = snapshot.filter((item) => item.sold > 0)

    if (soldProducts.length === 0 && snapshot.every((item) => item.actual === item.assigned)) {
      alert('Aucun écart détecté. Ajustez le stock attribué ou le stock réel compté avant de valider.')
      return
    }

    setIsProcessing(true)

    try {
      let saleNumber: string | undefined

      if (soldProducts.length > 0) {
        const subtotal = soldProducts.reduce((sum, item) => {
          const discountMultiplier = 1 - Math.min(Math.max(item.product.discountPct ?? 0, 0), 100) / 100
          const netPrice = Math.max(0, (item.product.price || 0) * discountMultiplier)
          return sum + netPrice * item.sold
        }, 0)

        const now = new Date().toISOString()
        const createLineId = () =>
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`

        const lineItems = soldProducts.map((item) => {
          const discountMultiplier = 1 - Math.min(Math.max(item.product.discountPct ?? 0, 0), 100) / 100
          const unitPrice = Math.max(0, (item.product.price || 0) * discountMultiplier)
          return {
            id: createLineId(),
            product_id: item.product.id,
            product_name: item.product.name,
            quantity: item.sold,
            unit_price: unitPrice,
            total_price: unitPrice * item.sold,
            created_at: now,
          }
        })

        const saleInsert = await supabase
          .from('sales')
          .insert({
            depot_id: 'consignations',
            contact_id: selectedPartner.id,
            subtotal_amount: subtotal,
            discount_amount: 0,
            total_amount: subtotal,
            payment_method: null,
            notes: 'Déclaration de vente en consignation',
            sale_date: now,
            line_items: lineItems,
          })
          .select()
          .single()

        if (saleInsert.error) throw saleInsert.error

        const sale = saleInsert.data
        saleNumber = sale?.sale_number ?? undefined
      }

      const inventoryTimestamp = new Date().toISOString()
      for (const item of snapshot) {
        const { error } = await supabase.rpc('update_consignment_remaining', {
          p_contact_id: selectedPartner.id,
          p_product_id: item.product.id,
          p_remaining: item.actual,
          p_inventory_at: inventoryTimestamp,
        })
        if (error) throw error
      }

      alert(
        soldProducts.length > 0
          ? `Déclaration enregistrée avec succès${saleNumber ? ` (${saleNumber})` : ''} !`
          : 'Inventaire consignation enregistré. Aucun écart détecté.'
      )

      await fetchProducts(selectedPartner.id)
    } catch (error) {
      console.error('Error creating declaration:', error)
      alert('Erreur lors de l\'enregistrement de la déclaration')
    } finally {
      setIsProcessing(false)
    }
  }

  const inventoryTotals = useMemo(() => {
    return inventoryRows.reduce(
      (acc, row) => {
        acc.sold += row.soldQuantity
        const discountMultiplier = 1 - Math.min(Math.max(row.discountPct ?? 0, 0), 100) / 100
        const basePrice = row.price || 0
        const netPrice = Math.max(0, basePrice * discountMultiplier)
        acc.value += netPrice * row.soldQuantity
        acc.discount += Math.max(0, basePrice - netPrice) * row.soldQuantity
        if (row.actualStock !== row.lastSavedAssigned) {
          acc.hasDiff = true
        }
        return acc
      },
      { sold: 0, value: 0, hasDiff: false, discount: 0 }
    )
  }, [inventoryRows])
  const remainingAmount = useMemo(() => {
    const delta = inventoryTotals.value - paidAmount
    return delta > 0 ? delta : 0
  }, [inventoryTotals.value, paidAmount])

  return (
    <div className="space-y-6 h-full">
      <ContactSelector
        category="Consignation"
        selectedContactId={selectedPartner?.id}
        onSelectContact={setSelectedPartner}
        required
      />

      {selectedPartner && (
        <>
          <div className="grid gap-3 rounded-[28px] border border-white/60 bg-white/70 p-4 shadow-[0_12px_32px_-30px_rgba(15,23,42,0.8)] backdrop-blur-md md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Stock prêté',
                hint: 'Valeur au coût',
                value: `${formatFr(partnerStockSummary?.totals.value ?? 0, 2)} DH`,
                accent: 'from-emerald-400/25 to-emerald-300/25',
                valueClass: 'text-emerald-600',
              },
              {
                label: 'CA mensuel',
                hint: 'Mois en cours',
                value: `${formatFr(contactKpis.monthlyRevenue, 2)} DH`,
                accent: 'from-sky-400/20 to-sky-300/20',
                valueClass: 'text-sky-600',
              },
              {
                label: 'CA moyen',
                hint: '6 derniers mois',
                value: `${formatFr(contactKpis.monthlyAverage, 2)} DH`,
                accent: 'from-violet-400/20 to-violet-300/20',
                valueClass: 'text-violet-600',
              },
              {
                label: 'Reste à payer',
                hint: 'Tous dépôts',
                value: `${formatFr(contactKpis.outstanding, 2)} DH`,
                accent: 'from-slate-900/80 to-slate-800/90',
                valueClass: 'text-white',
              },
            ].map((card) => (
              <div
                key={card.label}
                className={`rounded-2xl bg-gradient-to-br ${card.accent} px-4 py-3 shadow-inner text-slate-700`}
              >
                <p
                  className={`text-[9px] uppercase tracking-[0.28em] ${
                    card.accent.includes('slate-900') ? 'text-white/70' : 'text-slate-500'
                  }`}
                >
                  {card.label}
                </p>
                <p className={`text-[16px] font-semibold ${card.valueClass}`}>{card.value}</p>
                <p
                  className={`text-[10px] ${
                    card.accent.includes('slate-900') ? 'text-white/80' : 'text-slate-500/80'
                  }`}
                >
                  {card.hint}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="inline-flex items-center gap-1 rounded-2xl bg-black/5 p-0.5 text-[10px] font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setActiveMode('loan')}
                className={`h-8 rounded-2xl px-4 transition ${
                  activeMode === 'loan'
                    ? 'bg-white/80 text-slate-900 shadow'
                    : 'text-slate-700 hover:bg-black/10'
                }`}
              >
                Prêt de produits
              </button>
              <button
                type="button"
                onClick={() => setActiveMode('inventory')}
                className={`h-8 rounded-2xl px-4 transition ${
                  activeMode === 'inventory'
                    ? 'bg-white/80 text-slate-900 shadow'
                    : 'text-slate-700 hover:bg-black/10'
                }`}
              >
                Inventaire
              </button>
            </div>
            <div className="w-full md:max-w-xs">
                <input
                  type="search"
                  placeholder="Nom, code-barres ou catégorie…"
                  value={loanSearchTerm}
                  onChange={(e) => setLoanSearchTerm(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-slate-200 bg-white/80 px-4 text-[12px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
                />
              </div>
          </div>

          {activeMode === 'loan' ? (
            <div className="space-y-4">

              <ProductList
                depotId={CONSIGNATION_SOURCE_DEPOT}
                searchTerm={loanSearchTerm}
                onAddToCart={handleLoanFromCatalog}
              />

              {loanFeedback && (
                <div className="text-[11px] text-center">
                  <p
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 ${
                      loanFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-600 border border-rose-200'
                    }`}
                  >
                    <span className="msr text-[14px]">
                      {loanFeedback.type === 'success' ? 'check_circle' : 'error'}
                    </span>
                    {loanFeedback.message}
                  </p>
                </div>
              )}

              {partnerStockSummary && partnerStockSummary.rows.length > 0 && (
                <div className="lg:hidden rounded-2xl border border-white/60 bg-white/85 p-4 shadow-sm backdrop-blur">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        Stock prêté
                      </p>
                      <p className="text-[14px] font-semibold text-slate-800">
                        {partnerStockSummary.partner.full_name}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[18px] font-semibold text-slate-900">
                        {formatFr(partnerStockSummary.totals.quantity, 0)} pcs
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {partnerStockSummary.totals.references} réf.
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                    {partnerStockSummary.rows.map((row) => (
                      <article key={row.id} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white/90 px-3 py-2 shadow-sm">
                        <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-lg bg-slate-100">
                          {row.image ? (
                            <img src={row.image} alt={row.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-400">
                              <span className="msr text-[14px]">inventory_2</span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium text-slate-800 truncate">{row.name}</p>
                          <p className="text-[11px] text-slate-500">{formatFr(row.price || 0, 2)} DH</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[13px] font-semibold text-slate-900">{formatFr(row.quantity, 0)}</p>
                          <p className="text-[10px] text-slate-500">{formatInventoryDate(row.lastInventoryAt)}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <input
                  type="search"
                  placeholder="Nom ou catégorie…"
                  value={inventorySearchTerm}
                  onChange={(e) => setInventorySearchTerm(e.target.value)}
                  className="h-10 w-full rounded-2xl border border-slate-200 bg-white/80 px-4 text-[12px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
                />
              </div>

              {loading ? (
                <p className="text-[12px] text-slate-500 text-center py-8">Chargement du stock partenaire…</p>
              ) : filteredInventoryRows.length === 0 ? (
                <p className="rounded-2xl border border-white/60 bg-white/70 py-10 text-center text-[12px] text-slate-500 shadow-sm">
                  Ce partenaire n&apos;a pas encore de stock consignation enregistré.
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {filteredInventoryRows.map((product) => {
                    const discountMultiplier =
                      1 - Math.min(Math.max(product.discountPct ?? 0, 0), 100) / 100
                    const netPrice = Math.max(0, (product.price || 0) * discountMultiplier)
                    return (
                    <article
                      key={product.id}
                      className="h-full rounded-[26px] border border-white/60 bg-white/75 p-5 shadow-[0_22px_50px_-30px_rgba(15,23,42,0.8)] backdrop-blur-xl transition hover:-translate-y-0.5 hover:shadow-[0_34px_70px_-38px_rgba(15,23,42,0.85)]"
                    >
                      <div className="flex items-center gap-4 mb-4">
                        <div className="h-14 w-14 flex-shrink-0 rounded-2xl border border-white/60 bg-gradient-to-br from-white to-slate-100 shadow-inner overflow-hidden grid place-items-center">
                          {product.image ? (
                            <img src={product.image} alt={product.name} className="h-full w-full object-cover" />
                          ) : (
                            <span className="msr text-slate-400 text-[18px]">inventory_2</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-semibold text-slate-700 truncate">{product.name}</p>
                          <p className="text-[8px] text-slate-500">
                            Prix catalogue : {formatFr(product.price || 0, 2)} DH
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="inline-flex items-center rounded-full bg-emerald-50/90 px-3 py-1 text-[11px] font-semibold text-emerald-600 shadow-inner">
                            {formatFr(netPrice, 2)} DH
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                        <div className="text-center space-y-1">
                          <label className="text-[7px] font-medium text-slate-500 block text-center uppercase tracking-[0.12em]">
                            Stock prêté
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={product.assignedStock}
                            onChange={(e) => handleAssignedStockChange(product.id, Number(e.target.value))}
                            onBlur={() => void persistAssignedStock(product)}
                            disabled={product.savingAllocation || isProcessing}
                            className="h-10 w-full md:w-[110%] md:-ml-[5%] rounded-2xl border border-transparent bg-white/90 px-3 text-[12px] text-slate-700 text-center shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)] outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:bg-slate-100/80 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>

                        <div className="text-center space-y-1">
                          <label className="text-[7px] font-medium text-slate-500 block text-center uppercase tracking-[0.12em]">
                            Stock réel
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={product.actualStock}
                            onChange={(e) => handleActualStockChange(product.id, Number(e.target.value))}
                            className="h-10 w-full md:w-[110%] md:-ml-[5%] rounded-2xl border border-transparent bg-white/90 px-3 text-[12px] text-slate-700 text-center shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)] outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>

                        <div className="text-center space-y-1">
                          <label className="text-[7px] font-medium text-slate-500 block text-center uppercase tracking-[0.12em]">
                            Vendu
                          </label>
                          <div
                            className={`h-10 w-full md:w-[110%] md:-ml-[5%] rounded-2xl border px-3 flex items-center justify-center text-[12px] font-semibold shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)] ${
                              product.soldQuantity > 0
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-slate-50 text-slate-500'
                            }`}
                          >
                            {formatFr(product.soldQuantity, 0)}
                          </div>
                        </div>

                        <div className="text-center space-y-1">
                          <label className="text-[7px] font-medium text-slate-500 block text-center uppercase tracking-[0.12em]">
                            Remise (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            value={product.discountPct ?? 0}
                            onChange={(e) => handleDiscountChange(product.id, Number(e.target.value))}
                            className="h-10 w-full md:w-[110%] md:-ml-[5%] rounded-2xl border border-transparent bg-white/90 px-3 text-[12px] text-slate-700 text-center shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)] outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                      </div>
                    </article>
                    )
                  })}
                </div>
              )}

              <div className="rounded-[28px] border border-white/70 bg-white/90 p-6 shadow-[0_20px_60px_-38px_rgba(15,23,42,0.9)] backdrop-blur space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-1 text-[11px] font-semibold uppercase tracking-[0.3em] text-slate-500 shadow-inner">
                    <span className="msr text-[13px] text-slate-400">summarize</span>
                    <span>Récapitulatif</span>
                  </div>
                  <div className="grid gap-3 text-[12px] sm:grid-cols-3">
                    <div className="rounded-2xl bg-slate-50/80 px-4 py-2 text-center shadow-inner">
                      <p className="text-[9px] uppercase tracking-[0.2em] text-slate-500">Articles vendus</p>
                      <p className="text-[16px] font-semibold text-slate-900">{formatFr(inventoryTotals.sold, 0)}</p>
                    </div>
                    <div className="rounded-2xl bg-emerald-50/80 px-4 py-2 text-center shadow-inner">
                      <p className="text-[9px] uppercase tracking-[0.2em] text-emerald-500">Valeur</p>
                      <p className="text-[16px] font-semibold text-emerald-600">
                        {formatFr(inventoryTotals.value, 2)} DH
                      </p>
                    </div>
                    <div className="rounded-2xl bg-rose-50/80 px-4 py-2 text-center shadow-inner">
                      <p className="text-[9px] uppercase tracking-[0.2em] text-rose-500">Remise</p>
                      <p className="text-[16px] font-semibold text-rose-500">
                        -{formatFr(inventoryTotals.discount, 2)} DH
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 text-[12px] md:grid-cols-3">
                  <div className="space-y-1 text-center">
                    <label className="text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                      Mode de paiement
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'card' | 'transfer' | 'other')}
                      className="h-11 w-full rounded-2xl border border-slate-200 bg-white/80 px-3 text-[12px] text-slate-700 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-200"
                    >
                      <option value="cash">Espèces</option>
                      <option value="card">Carte</option>
                      <option value="transfer">Virement</option>
                      <option value="other">Autre</option>
                    </select>
                  </div>
                  <div className="space-y-1 text-center">
                    <label className="text-[9px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                      Total payé
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={paidAmount}
                      onChange={(e) => handlePaidAmountChange(Number(e.target.value))}
                      className="h-11 w-full rounded-2xl border border-slate-200 bg-white/80 px-3 text-[12px] text-slate-700 text-center outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
                  <div className="rounded-2xl bg-slate-900/90 px-4 py-3 text-center text-white shadow-inner">
                    <p className="text-[9px] uppercase tracking-[0.3em] text-white/70">Reste à payer</p>
                    <p className="text-[20px] font-semibold">{formatFr(remainingAmount, 2)} DH</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isProcessing || products.some((p) => p.savingAllocation)}
                  onClick={handleSubmitDeclaration}
                  className="mt-2 w-full rounded-full bg-gradient-to-r from-emerald-400 via-emerald-500 to-emerald-500 py-3 text-[12px] font-semibold text-white shadow-[0_12px_24px_-18px_rgba(16,185,129,0.9)] transition hover:from-emerald-500 hover:via-emerald-500 hover:to-emerald-600 disabled:cursor-not-allowed disabled:brightness-90"
                >
                  {isProcessing
                    ? 'Enregistrement…'
                    : inventoryTotals.hasDiff
                    ? 'Valider l’inventaire'
                    : 'Sauvegarder'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
