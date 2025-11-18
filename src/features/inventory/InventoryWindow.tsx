import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { Select, type Option } from '@/shared/components/Select'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'
const roundQuantity = (value: number): number => Math.round(value * 10000) / 10000
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { useWallpaperTone } from '@/shared/hooks/useWallpaperTone'
import { ArrivalFormWindow, type ArrivalFormResult } from '@/features/inventory/ArrivalFormWindow'

const ARRIVALS_STORAGE_KEY = 'inventory_arrivals_v1'
const MAX_ARRIVAL_HISTORY = 200
const MAX_SALE_HISTORY = 200
const SALE_LINES_CHUNK_SIZE = 99

type ArrivalType = 'order' | 'return'
type ArrivalStage =
  | 'draft'
  | 'ordered'
  | 'deposit'
  | 'paid'
  | 'validated'
  | 'initiated'
  | 'received'
  | 'restocked'

type TransferStatus = 'pending' | 'inTransit' | 'completed' | 'cancelled'

type TransferFormPayload = {
  id?: string
  productId: string
  fromDepot: string
  toDepot: string
  quantity: number
  status: TransferStatus
  createdAt: string
  notes?: string
}

type TransferFormWindowProps = {
  title: string
  onCancel: () => void
  onSubmit: (payload: TransferFormPayload) => Promise<void> | void
  products: Array<{ id: string; name: string; category?: string; cost?: number }>
  depots: Array<{ id: string; label: string }>
  initialValue?: TransferRecord | null
  availableStock: Record<string, Record<string, number>>
}

function TransferFormWindow({ title, onCancel, onSubmit, products, depots, initialValue, availableStock }: TransferFormWindowProps) {
  const isEditing = Boolean(initialValue)
  const defaultProductId = products[0]?.id ?? ''
  const defaultFrom = depots[0]?.id ?? ''
  const defaultTo = depots.find((d) => d.id !== defaultFrom)?.id ?? ''

  const [form, setForm] = useState({
    productId: initialValue?.productId ?? defaultProductId,
    fromDepot: initialValue?.fromDepot ?? defaultFrom,
    toDepot: initialValue?.toDepot ?? defaultTo,
    quantity: initialValue?.quantity ?? 1,
    status: initialValue?.status ?? ('pending' as TransferStatus),
    notes: initialValue?.notes ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<'productId' | 'fromDepot' | 'toDepot' | 'quantity', string>>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const nextProductId = initialValue?.productId ?? (products[0]?.id ?? '')
    const nextFrom = initialValue?.fromDepot ?? (depots[0]?.id ?? '')
    const nextTo = initialValue?.toDepot ?? depots.find((depot) => depot.id !== nextFrom)?.id ?? ''
    setForm({
      productId: nextProductId,
      fromDepot: nextFrom,
      toDepot: nextTo,
      quantity: initialValue?.quantity ?? 1,
      status: initialValue?.status ?? 'pending',
      notes: initialValue?.notes ?? '',
    })
  }, [initialValue])

  useEffect(() => {
    if (!depots.length) {
      setForm((prev) => ({ ...prev, fromDepot: '', toDepot: '' }))
      return
    }
    if (!depots.some((depot) => depot.id === form.fromDepot)) {
      const nextFrom = depots[0]?.id ?? ''
      const nextTo = depots.find((depot) => depot.id !== nextFrom)?.id ?? ''
      setForm((prev) => ({ ...prev, fromDepot: nextFrom, toDepot: nextTo }))
      return
    }
    if (!depots.some((depot) => depot.id === form.toDepot) || form.toDepot === form.fromDepot) {
      const nextTo = depots.find((depot) => depot.id !== form.fromDepot)?.id ?? ''
      setForm((prev) => ({ ...prev, toDepot: nextTo }))
    }
  }, [depots, form.fromDepot, form.toDepot])

  const getAvailableQuantity = useCallback(
    (productId: string, depotId: string) => availableStock[productId]?.[depotId] ?? 0,
    [availableStock]
  )

  const filteredProducts = useMemo(() => {
    if (!form.fromDepot) return products
    const eligible = products.filter((product) => getAvailableQuantity(product.id, form.fromDepot) > 0)
    if (
      isEditing &&
      initialValue &&
      initialValue.fromDepot === form.fromDepot &&
      initialValue.productId &&
      !eligible.some((product) => product.id === initialValue.productId)
    ) {
      const match = products.find((product) => product.id === initialValue.productId)
      if (match) return [match, ...eligible.filter((product) => product.id !== match.id)]
    }
    return eligible
  }, [form.fromDepot, getAvailableQuantity, products, initialValue, isEditing])

  const productOptions = useMemo<Option[]>(
    () => filteredProducts.map((product) => ({ value: product.id, label: product.name })),
    [filteredProducts]
  )
  const statusOptions = useMemo<Option[]>(
    () => Object.entries(TRANSFER_STATUS_LABELS).map(([key, label]) => ({ value: key, label })),
    []
  )
  const depotOptions = useMemo<Option[]>(
    () => depots.map((depot) => ({ value: depot.id, label: depot.label })),
    [depots]
  )
  const toDepotOptions = useMemo<Option[]>(
    () => depotOptions.filter((option) => option.value !== form.fromDepot),
    [depotOptions, form.fromDepot]
  )

  const inputBase =
    'w-full h-8 rounded-full bg-white/90 border border-slate-200 px-3 text-[11px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const labelBase = 'block text-[12px] text-slate-600 mb-1 pl-2'
  const submitLabel = submitting ? (isEditing ? 'Mise à jour…' : 'Enregistrement…') : isEditing ? 'Mettre à jour' : 'Enregistrer'

  useEffect(() => {
    if (!filteredProducts.length) {
      if (form.productId !== '') {
        setForm((prev) => ({ ...prev, productId: '' }))
      }
      return
    }
    if (!filteredProducts.some((product) => product.id === form.productId)) {
      setForm((prev) => ({ ...prev, productId: filteredProducts[0]?.id ?? '' }))
    }
  }, [filteredProducts, form.productId])

  const effectiveAvailableQuantity = useMemo(() => {
    if (!form.productId || !form.fromDepot) return 0
    const base = getAvailableQuantity(form.productId, form.fromDepot)
    if (
      isEditing &&
      initialValue &&
      initialValue.status === 'completed' &&
      initialValue.productId === form.productId &&
      initialValue.fromDepot === form.fromDepot
    ) {
      return base + initialValue.quantity
    }
    return base
  }, [form.productId, form.fromDepot, getAvailableQuantity, initialValue, isEditing])

  useEffect(() => {
    setForm((prev) => {
      const nextQuantity = (() => {
        if (effectiveAvailableQuantity <= 0) return 0
        if (!Number.isFinite(prev.quantity) || prev.quantity <= 0) return Math.min(1, effectiveAvailableQuantity)
        return Math.min(prev.quantity, effectiveAvailableQuantity)
      })()
      if (nextQuantity === prev.quantity) return prev
      return { ...prev, quantity: nextQuantity }
    })
  }, [effectiveAvailableQuantity])

  const validate = () => {
    const result: Partial<Record<'productId' | 'fromDepot' | 'toDepot' | 'quantity', string>> = {}
    if (!form.productId) result.productId = 'Produit requis'
    if (!form.fromDepot) result.fromDepot = 'Dépôt requis'
    if (!form.toDepot) {
      result.toDepot = 'Destination requise'
    } else if (form.toDepot === form.fromDepot) {
      result.toDepot = 'Choisissez un dépôt différent'
    }
    if (!(Number.isFinite(form.quantity) && form.quantity > 0)) {
      result.quantity = 'Quantité invalide'
    } else if (effectiveAvailableQuantity <= 0) {
      result.quantity = 'Stock insuffisant pour ce dépôt'
    } else if (form.quantity > effectiveAvailableQuantity) {
      result.quantity = `Stock disponible: ${effectiveAvailableQuantity}`
    }
    setErrors(result)
    return Object.keys(result).length === 0
  }

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!validate()) return
      setSubmitting(true)
      setSubmitError(null)
      const createdAt = initialValue?.createdAt ?? new Date().toISOString()
      const payload: TransferFormPayload = {
        id: initialValue?.id,
        productId: form.productId,
        fromDepot: form.fromDepot,
        toDepot: form.toDepot,
        quantity: form.quantity,
        status: form.status,
        createdAt,
        notes: form.notes.trim() ? form.notes.trim() : undefined,
      }
      try {
        await onSubmit(payload)
      } catch (error) {
        console.error('Transfer creation failed', error)
        setSubmitError('Création impossible pour le moment. Réessayez plus tard.')
        setSubmitting(false)
        return
      }
      setSubmitting(false)
    },
    [form, onSubmit]
  )

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
        onClick={onCancel}
      />
      <MacWindow
        title={title}
        width={540}
        height={420}
        zIndex={1000}
        onClose={onCancel}
        centered
        draggable={false}
        showTitlebar
        showMinimize={false}
        showMaximize={false}
        compactTitlebar
      >
        <form onSubmit={handleSubmit} className="h-full text-slate-800 flex flex-col" aria-busy={submitting}>
          <div className="px-5 pt-4 pb-0 flex-1 overflow-y-auto min-h-0">
            <div className="w-full grid grid-cols-2 gap-x-3 gap-y-3 pb-3">
              <div>
                <label className={labelBase}>De</label>
                <Select
                  value={form.fromDepot}
                  onChange={(nextValue) => setForm((prev) => ({ ...prev, fromDepot: nextValue }))}
                  options={depotOptions.length ? depotOptions : [{ value: '', label: 'Aucun dépôt disponible' }]}
                  placeholder="Sélectionner…"
                  disabled={submitting || !depots.length}
                  className={errors.fromDepot ? 'border-rose-400 focus:ring-rose-200' : ''}
                />
                {errors.fromDepot && <p className="mt-1 pl-2 text-[11px] text-rose-600">{errors.fromDepot}</p>}
              </div>
              <div>
                <label className={labelBase}>Vers</label>
                <Select
                  value={form.toDepot}
                  onChange={(nextValue) => setForm((prev) => ({ ...prev, toDepot: nextValue }))}
                  options={toDepotOptions.length ? toDepotOptions : [{ value: '', label: 'Aucun dépôt disponible' }]}
                  placeholder={depots.length < 2 ? 'Ajoutez un autre dépôt' : 'Sélectionner…'}
                  disabled={submitting || depots.length < 2}
                  className={errors.toDepot ? 'border-rose-400 focus:ring-rose-200' : ''}
                />
                {errors.toDepot && <p className="mt-1 pl-2 text-[11px] text-rose-600">{errors.toDepot}</p>}
              </div>
              <div className="col-span-2">
                <label className={labelBase}>Produit</label>
                <Select
                  value={form.productId}
                  onChange={(nextValue) => setForm((prev) => ({ ...prev, productId: nextValue }))}
                  options={productOptions.length ? productOptions : [{ value: '', label: 'Aucun produit disponible' }]}
                  placeholder="Sélectionner un produit…"
                  disabled={submitting || !productOptions.length}
                  className={errors.productId ? 'border-rose-400 focus:ring-rose-200' : ''}
                />
                {errors.productId && <p className="mt-1 pl-2 text-[11px] text-rose-600">{errors.productId}</p>}
                {!errors.productId && !productOptions.length && (
                  <p className="mt-1 pl-2 text-[11px] text-slate-500">Aucun stock disponible pour ce dépôt.</p>
                )}
              </div>
              <div>
                <label className={labelBase}>Statut</label>
                <Select
                  value={form.status}
                  onChange={(nextValue) => setForm((prev) => ({ ...prev, status: nextValue as TransferStatus }))}
                  options={statusOptions}
                  placeholder="Sélectionner…"
                  disabled={submitting}
                />
              </div>
              <div>
                <label className={labelBase}>Quantité</label>
                <input
                  type="number"
                  min={effectiveAvailableQuantity > 0 ? 1 : 0}
                  max={effectiveAvailableQuantity > 0 ? effectiveAvailableQuantity : undefined}
                  className={`${inputBase} ${errors.quantity ? 'border-rose-400 focus:ring-rose-200' : ''}`}
                  value={form.quantity}
                  onChange={(event) => {
                    const value = Number(event.target.value)
                    if (!Number.isFinite(value)) {
                      setForm((prev) => ({ ...prev, quantity: 0 }))
                      return
                    }
                    if (effectiveAvailableQuantity > 0) {
                      const clamped = Math.min(Math.max(1, value), effectiveAvailableQuantity)
                      setForm((prev) => ({ ...prev, quantity: clamped }))
                    } else {
                      setForm((prev) => ({ ...prev, quantity: Math.max(0, value) }))
                    }
                  }}
                  disabled={submitting || !form.productId || effectiveAvailableQuantity <= 0}
                  aria-invalid={!!errors.quantity}
                />
                {errors.quantity && <p className="mt-1 text-[11px] text-rose-600">{errors.quantity}</p>}
                {!errors.quantity && form.productId && form.fromDepot ? (
                  <p className="mt-1 text-[11px] text-slate-500">Stock disponible: {effectiveAvailableQuantity}</p>
                ) : null}
              </div>
              <div className="col-span-2">
                <label className={labelBase}>Notes</label>
                <textarea
                  className="w-full min-h-[48px] max-h-[120px] resize-none rounded-2xl bg-white/90 border border-slate-200 px-3 py-2 text-[11px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300"
                  value={form.notes}
                  onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                  disabled={submitting}
                />
              </div>
            </div>
          </div>
          {submitError && <p className="px-5 pt-2 text-[11px] text-rose-600">{submitError}</p>}
          <div className="px-5 pt-3 pb-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-8 px-4 rounded-full bg-rose-500/90 text-white text-[12px] shadow-sm hover:bg-rose-600/90 focus:outline-none focus:ring-2 focus:ring-rose-200 disabled:opacity-60 disabled:pointer-events-none"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 px-4 rounded-full bg-emerald-500/90 text-white text-[12px] shadow-sm hover:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-200 disabled:opacity-60 disabled:pointer-events-none"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </MacWindow>
    </>,
    document.body
  )
}

type TransferRecord = {
  id: string
  createdAt: string
  status: TransferStatus
  productId: string
  productName: string
  productCategory?: string
  fromDepot: string
  toDepot: string
  quantity: number
  notes?: string
}

type SaleRecord = {
  id: string
  saleId: string
  createdAt: string
  productId: string
  productName: string
  productCategory?: string
  quantity: number
  depotId: string
}

type MovementKind = 'arrival' | 'arrivalReturn' | 'transferIn' | 'transferOut' | 'sale'

type MovementRow = {
  id: string
  sourceId: string
  createdAt: string
  kind: MovementKind
  productId: string
  productName: string
  productCategory?: string
  quantity: number
  depotId: string
  fromDepot?: string
  toDepot?: string
}

type MovementCardFilter = 'all' | 'incoming' | 'outgoing' | 'arrivals' | 'transfers' | 'sales'

type MovementSummary = {
  inQuantity: number
  outQuantity: number
  netQuantity: number
  arrivalCount: number
  returnCount: number
  transferCount: number
  saleCount: number
}

const MOVEMENT_KIND_META: Record<MovementKind, { label: string; direction: 'in' | 'out'; accent: string }> = {
  arrival: { label: 'Arrivage', direction: 'in', accent: 'text-emerald-600' },
  arrivalReturn: { label: 'Retour fournisseur', direction: 'out', accent: 'text-rose-500' },
  transferIn: { label: 'Transfert entrant', direction: 'in', accent: 'text-sky-600' },
  transferOut: { label: 'Transfert sortant', direction: 'out', accent: 'text-amber-600' },
  sale: { label: 'Vente', direction: 'out', accent: 'text-rose-500' },
}

type ArrivalRecord = {
  id: string
  createdAt: string
  type: ArrivalType
  stage: ArrivalStage
  productId: string
  productName: string
  productCategory?: string
  supplierId: string
  supplierName: string
  supplierCompany?: string
  orderReference: string
  depotQuantities: Record<string, number>
  totalQuantity: number
  unitCost: number
  totalCost: number
  expectedDate?: string
  refundAmount?: number
  origin?: string
  reason?: string
  costSupplierPrice: number
  costInsurance: number
  costImportVat: number
  costLabFees: number
  costInternalTransport: number
  costDocumentation: number
  costBankFees: number
  costCustomsDuties: number
  costForwardingFees: number
  costMaritimeTransport: number
  costPackaging: number
  costUnits: number
}

const ARRIVAL_STAGE_LABELS: Record<ArrivalStage, string> = {
  draft: 'Brouillon',
  ordered: 'Commande',
  deposit: 'Avance',
  paid: 'Payée',
  validated: 'Validée',
  initiated: 'Retour',
  received: 'Retour',
  restocked: 'Retour',
}

const ARRIVAL_STAGE_ACCENTS: Record<ArrivalStage, string> = {
  draft: 'text-red-600/80',
  ordered: 'text-rose-600/80',
  deposit: 'text-amber-600/80',
  paid: 'text-emerald-600/80',
  validated: 'text-sky-700/80',
  initiated: 'text-rose-600/80',
  received: 'text-rose-600/80',
  restocked: 'text-rose-600/80',
}

const ARRIVAL_STAGE_ICONS: Record<ArrivalStage, string> = {
  draft: 'note',
  ordered: 'shopping_cart',
  deposit: 'payments',
  paid: 'credit_score',
  validated: 'task_alt',
  initiated: 'assignment_return',
  received: 'assignment_return',
  restocked: 'assignment_return',
}

const ARRIVAL_TYPE_LABELS: Record<ArrivalType, string> = {
  order: 'Commande',
  return: 'Retour',
}

const ARRIVAL_TYPE_ACCENTS: Record<ArrivalType, string> = {
  order: 'text-slate-700',
  return: 'text-sky-600',
}

const ARRIVAL_TYPE_ICONS: Record<ArrivalType, string> = {
  order: 'inventory_2',
  return: 'assignment_return',
}

type ArrivalFilters = {
  stages: ArrivalStage[]
  types: ArrivalType[]
  suppliers: string[]
  startDate: string | null
  endDate: string | null
}

type ArrivalQuickFilter = 'all' | 'returns' | ArrivalStage

const ARRIVAL_STAGE_ORDER: ArrivalStage[] = [
  'draft',
  'ordered',
  'deposit',
  'paid',
  'validated',
  'initiated',
  'received',
  'restocked',
]

const ARRIVAL_TYPES: ArrivalType[] = ['order', 'return']

const DEFAULT_ARRIVAL_FILTERS: ArrivalFilters = {
  stages: [],
  types: [],
  suppliers: [],
  startDate: null,
  endDate: null,
}

type TransferFilters = {
  statuses: TransferStatus[]
  fromDepots: string[]
  toDepots: string[]
  startDate: string | null
  endDate: string | null
}

const DEFAULT_TRANSFER_FILTERS: TransferFilters = {
  statuses: [],
  fromDepots: [],
  toDepots: [],
  startDate: null,
  endDate: null,
}

type FilterButtonSnapshot = {
  popoverLeft: number
  popoverTop: number
  anchorRect: { left: number; top: number; width: number; height: number }
  viewport: { width: number; height: number }
  buttonStyles: {
    fontSize?: string
    lineHeight?: string
    gap?: string
    paddingTop?: string
    paddingBottom?: string
    paddingLeft?: string
    paddingRight?: string
    borderRadius?: string
    iconWidth?: string
    iconHeight?: string
  } | null
  badgeStyles: {
    fontSize?: string
    lineHeight?: string
    paddingInline?: string
    paddingLeft?: string
    paddingRight?: string
    minWidth?: string
    height?: string
    borderRadius?: string
  } | null
  buttonBox: { width: number; height: number }
  buttonScale: { x: number; y: number }
}

const TRANSFER_STATUS_LABELS: Record<TransferStatus, string> = {
  pending: 'En attente',
  inTransit: 'En cours',
  completed: 'Complété',
  cancelled: 'Annulé',
}

const TRANSFER_STATUS_ACCENTS: Record<TransferStatus, string> = {
  pending: 'text-amber-600/80',
  inTransit: 'text-blue-600/80',
  completed: 'text-emerald-600/80',
  cancelled: 'text-red-600/80',
}

const TRANSFER_STATUS_ICONS: Record<TransferStatus, string> = {
  pending: 'schedule',
  inTransit: 'local_shipping',
  completed: 'task_alt',
  cancelled: 'cancel',
}

const arrivalDateFormatter = new Intl.DateTimeFormat('fr-FR', {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

type SupabaseArrivalRow = {
  id: string
  created_at: string
  arrival_type: ArrivalType
  arrival_stage: ArrivalStage
  product_id: string | null
  supplier_id: string | null
  supplier_name: string | null
  product_name: string | null
  order_reference: string | null
  depot_quantities: Record<string, number> | null
  total_quantity: number | null
  unit_cost: number | null
  total_cost: number | null
  cost_supplier_price: number | null
  cost_insurance: number | null
  cost_import_vat: number | null
  cost_lab_fees: number | null
  cost_internal_transport: number | null
  cost_documentation: number | null
  cost_bank_fees: number | null
  cost_customs_duties: number | null
  cost_forwarding_fees: number | null
  cost_maritime_transport: number | null
  cost_packaging: number | null
  cost_units: number | null
  expected_date: string | null
  refund_amount: number | null
  origin: string | null
  reason: string | null
}

type SupabaseTransferRow = {
  id: string
  created_at: string | null
  updated_at: string | null
  status: string | null
  product_id: string | null
  product_name: string | null
  product_category: string | null
  from_depot: string | null
  to_depot: string | null
  quantity: number | null
  notes: string | null
}

type SupabaseSaleRow = {
  id: string
  sale_date: string | null
  depot_id: string | null
}

type SupabaseSaleLineRow = {
  id: string | null
  sale_id: string | null
  product_id: string | null
  product_name: string | null
  quantity: number | string | null
}

function mapSupabaseArrival(row: SupabaseArrivalRow): ArrivalRecord {
  const depotQuantities = sanitizeDepotQuantities(row.depot_quantities ?? {})
  const totalQuantity = typeof row.total_quantity === 'number' ? Math.max(0, Math.round(row.total_quantity)) : 0
  const unitCost = typeof row.unit_cost === 'number' && Number.isFinite(row.unit_cost) ? row.unit_cost : 0
  const totalCost = typeof row.total_cost === 'number' && Number.isFinite(row.total_cost) ? row.total_cost : unitCost * totalQuantity
  const fallbackName = row.product_name || row.order_reference || row.supplier_name || 'Arrivage'
  const toNumber = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
  const toUnits = (value: number | null | undefined) => Math.max(0, Math.round(toNumber(value)))

  const derivedSupplierCompany = supplierCompanyLabel(row.supplier_name)

  return {
    id: row.id,
    createdAt: row.created_at ?? new Date().toISOString(),
    type: row.arrival_type === 'return' ? 'return' : 'order',
    stage: row.arrival_stage,
    productId: row.product_id ?? '',
    productName: fallbackName,
    productCategory: undefined,
    supplierId: row.supplier_id ?? '',
    supplierName: row.supplier_name ?? '—',
    supplierCompany: derivedSupplierCompany === '—' ? undefined : derivedSupplierCompany,
    orderReference: row.order_reference ?? '',
    depotQuantities,
    totalQuantity,
    unitCost,
    totalCost,
    expectedDate: row.expected_date ?? undefined,
    refundAmount: row.refund_amount ?? undefined,
    origin: row.origin ?? undefined,
    reason: row.reason ?? undefined,
    costSupplierPrice: toNumber(row.cost_supplier_price),
    costInsurance: toNumber(row.cost_insurance),
    costImportVat: toNumber(row.cost_import_vat),
    costLabFees: toNumber(row.cost_lab_fees),
    costInternalTransport: toNumber(row.cost_internal_transport),
    costDocumentation: toNumber(row.cost_documentation),
    costBankFees: toNumber(row.cost_bank_fees),
    costCustomsDuties: toNumber(row.cost_customs_duties),
    costForwardingFees: toNumber(row.cost_forwarding_fees),
    costMaritimeTransport: toNumber(row.cost_maritime_transport),
    costPackaging: toNumber(row.cost_packaging),
    costUnits: toUnits(row.cost_units ?? totalQuantity),
  }
}

function mapSupabaseTransfer(row: SupabaseTransferRow, products: Array<{ id: string; name?: string; category?: string }>): TransferRecord {
  const product = row.product_id ? products.find((item) => item.id === row.product_id) : undefined
  const quantity = typeof row.quantity === 'number' && Number.isFinite(row.quantity) ? Math.max(0, Math.round(row.quantity)) : 0
  const fallbackName = row.product_name || product?.name || 'Transfert'
  const fallbackCategory = row.product_category || product?.category

  const status = ['pending', 'inTransit', 'completed', 'cancelled'].includes(String(row.status))
    ? (row.status as TransferStatus)
    : 'pending'

  return {
    id: row.id,
    createdAt: row.created_at ?? new Date().toISOString(),
    status,
    productId: row.product_id ?? '',
    productName: fallbackName,
    productCategory: fallbackCategory,
    fromDepot: row.from_depot ?? '',
    toDepot: row.to_depot ?? '',
    quantity,
    notes: row.notes ?? undefined,
  }
}

function sanitizeDepotQuantities(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {}
  const record = value as Record<string, unknown>
  const output: Record<string, number> = {}
  Object.entries(record).forEach(([key, qty]) => {
    const num = Number(qty)
    if (Number.isFinite(num) && num > 0) {
      output[key] = Math.round(num)
    }
  })
  return output
}

function toPositiveInteger(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0
    return Math.round(value)
  }
  if (typeof value === 'string') {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) return 0
    return Math.round(parsed)
  }
  return 0
}

function readStoredArrivals(): ArrivalRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(ARRIVALS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const type = (entry as any).type as ArrivalType
        const stage = (entry as any).stage as ArrivalStage
        const createdAt = typeof (entry as any).createdAt === 'string' ? (entry as any).createdAt : new Date().toISOString()
        const unitCost = Number((entry as any).unitCost)
        const totalQuantity = Number((entry as any).totalQuantity)
        const totalCost = Number.isFinite((entry as any).totalCost)
          ? Number((entry as any).totalCost)
          : (Number.isFinite(unitCost) ? unitCost : 0) * (Number.isFinite(totalQuantity) ? totalQuantity : 0)
        const costSupplierPrice = Number((entry as any).costSupplierPrice)
        const costInsurance = Number((entry as any).costInsurance)
        const costImportVat = Number((entry as any).costImportVat)
        const costLabFees = Number((entry as any).costLabFees)
        const costInternalTransport = Number((entry as any).costInternalTransport)
        const costDocumentation = Number((entry as any).costDocumentation)
        const costBankFees = Number((entry as any).costBankFees)
        const costCustomsDuties = Number((entry as any).costCustomsDuties)
        const costForwardingFees = Number((entry as any).costForwardingFees)
        const costMaritimeTransport = Number((entry as any).costMaritimeTransport)
        const costPackaging = Number((entry as any).costPackaging)
        const costUnits = Number((entry as any).costUnits)
        const storedCompany =
          typeof (entry as any).supplierCompany === 'string' ? (entry as any).supplierCompany : undefined
        const normalizedStoredCompany = storedCompany && storedCompany.trim() ? storedCompany.trim() : ''
        const fallbackCompany = supplierCompanyLabel((entry as any).supplierName)
        const record: ArrivalRecord = {
          id: typeof (entry as any).id === 'string' ? (entry as any).id : `arr-${createdAt}`,
          createdAt,
          type: type === 'return' ? 'return' : 'order',
          stage: (
            stage === 'ordered' ||
            stage === 'deposit' ||
            stage === 'paid' ||
            stage === 'validated' ||
            stage === 'initiated' ||
            stage === 'received' ||
            stage === 'restocked'
              ? stage
              : 'draft'
          ),
          productId: typeof (entry as any).productId === 'string' ? (entry as any).productId : '',
          productName: typeof (entry as any).productName === 'string' ? (entry as any).productName : '',
          productCategory: typeof (entry as any).productCategory === 'string' ? (entry as any).productCategory : undefined,
          supplierId: typeof (entry as any).supplierId === 'string' ? (entry as any).supplierId : '',
          supplierName: typeof (entry as any).supplierName === 'string' ? (entry as any).supplierName : '',
          supplierCompany:
            normalizedStoredCompany || (fallbackCompany === '—' ? undefined : fallbackCompany),
          orderReference: typeof (entry as any).orderReference === 'string' ? (entry as any).orderReference : '',
          depotQuantities: sanitizeDepotQuantities((entry as any).depotQuantities),
          totalQuantity: Number.isFinite(totalQuantity) ? Math.max(0, Math.round(totalQuantity)) : 0,
          unitCost: Number.isFinite(unitCost) ? unitCost : 0,
          totalCost,
          expectedDate: typeof (entry as any).expectedDate === 'string' ? (entry as any).expectedDate : undefined,
          refundAmount: Number.isFinite((entry as any).refundAmount) ? Number((entry as any).refundAmount) : undefined,
          origin: typeof (entry as any).origin === 'string' ? (entry as any).origin : undefined,
          reason: typeof (entry as any).reason === 'string' ? (entry as any).reason : undefined,
          costSupplierPrice: Number.isFinite(costSupplierPrice) ? costSupplierPrice : 0,
          costInsurance: Number.isFinite(costInsurance) ? costInsurance : 0,
          costImportVat: Number.isFinite(costImportVat) ? costImportVat : 0,
          costLabFees: Number.isFinite(costLabFees) ? costLabFees : 0,
          costInternalTransport: Number.isFinite(costInternalTransport) ? costInternalTransport : 0,
          costDocumentation: Number.isFinite(costDocumentation) ? costDocumentation : 0,
          costBankFees: Number.isFinite(costBankFees) ? costBankFees : 0,
          costCustomsDuties: Number.isFinite(costCustomsDuties) ? costCustomsDuties : 0,
          costForwardingFees: Number.isFinite(costForwardingFees) ? costForwardingFees : 0,
          costMaritimeTransport: Number.isFinite(costMaritimeTransport) ? costMaritimeTransport : 0,
          costPackaging: Number.isFinite(costPackaging) ? costPackaging : 0,
          costUnits: Number.isFinite(costUnits) ? Math.max(0, Math.round(costUnits)) : 0,
        }
        return record
      })
      .filter((record): record is ArrivalRecord => record !== null)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, MAX_ARRIVAL_HISTORY)
  } catch {
    return []
  }
}

function formatArrivalDateLabel(value: string): string {
  try {
    return arrivalDateFormatter.format(new Date(value))
  } catch {
    return value
  }
}

function normalizeSupplierLabel(value?: string | null): string {
  const label = typeof value === 'string' ? value.trim() : ''
  return label || '—'
}

function supplierCompanyLabel(value?: string | null): string {
  const label = normalizeSupplierLabel(value)
  if (label === '—') return label

  const parenMatch = /\(([^)]+)\)/.exec(label)
  if (parenMatch) {
    const candidate = normalizeSupplierLabel(parenMatch[1])
    if (candidate !== '—') return candidate
  }

  const spacedSegments = label.split(/\s[-–—|·/]\s/).map((part) => part.trim()).filter(Boolean)
  const compactSegments: string[][] = []
  if (spacedSegments.length <= 1) {
    const fallbackSeparators = [' -', '- ', ' —', '— ', ' –', '– ', ' |', '| ', ' ·', '· ', ' /', '/ ']
    fallbackSeparators.forEach((sep) => {
      if (label.includes(sep)) {
        const parts = label.split(sep).map((part) => part.trim()).filter(Boolean)
        if (parts.length > 1) compactSegments.push(parts)
      }
    })
  }
  const segments = spacedSegments.length > 1 ? spacedSegments : compactSegments.find((parts) => parts.length > 1) ?? []
  if (segments.length > 1) {
    const scored = segments.map((segment) => ({
      value: segment,
      score: scoreCompanyCandidate(segment),
    }))
    scored.sort((a, b) => b.score - a.score)
    const best = scored[0]
    if (best && (best.score > 0 || segments.length === 2)) {
      return normalizeSupplierLabel(best.value)
    }
    return normalizeSupplierLabel(segments[segments.length - 1])
  }

  return label
}

function scoreCompanyCandidate(value: string): number {
  let score = 0
  const lower = value.toLowerCase()
  const companyHints = [
    'sarl',
    's.a',
    'sas',
    'sasu',
    'holding',
    'group',
    'company',
    'commerce',
    'market',
    'distribution',
    'import',
    'export',
    'industrie',
    'factory',
    'laboratoire',
    'laboratory',
    'beauty',
    'store',
    'shop',
    'boutique',
    'maroc',
    'corp',
    'inc',
    'llc',
  ]
  if (companyHints.some((hint) => lower.includes(hint))) score += 4
  if (/\d/.test(value)) score += 1
  if (/[&@]/.test(value)) score += 1
  if (value === value.toUpperCase() && value.length >= 4) score += 1
  const wordCount = value.split(/\s+/).filter(Boolean).length
  if (wordCount >= 3) score += 1
  if (wordCount <= 1) score -= 1
  if (/^[A-Z][a-z]+(\s[A-Z][a-z]+){0,2}$/.test(value)) score -= 1
  return score
}

function resolveArrivalSupplierLabel(record: Pick<ArrivalRecord, 'supplierName' | 'supplierCompany'>): string {
  const company = record.supplierCompany ? normalizeSupplierLabel(record.supplierCompany) : '—'
  if (company !== '—') return company
  return supplierCompanyLabel(record.supplierName)
}

async function enrichArrivalSupplierCompanies(records: ArrivalRecord[]): Promise<ArrivalRecord[]> {
  const supplierIds = records.map((record) => record.supplierId).filter(Boolean)
  if (!supplierIds.length) return records
  const uniqueIds = Array.from(new Set(supplierIds))
  if (!uniqueIds.length) return records

  try {
    const { data, error } = await supabase
      .from('contacts')
      .select('id, company, societe, full_name, nom')
      .in('id', uniqueIds)

    if (error) throw error

    const companyById = new Map<string, string>()
    ;(data ?? []).forEach((row: any) => {
      const id = typeof row?.id === 'string' ? row.id : String(row?.id ?? '')
      if (!id) return
      const candidates = [row?.company, row?.societe, row?.full_name, row?.nom]
      const label = candidates
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .find((value) => value.length > 0)
      if (label) {
        companyById.set(id, normalizeSupplierLabel(label))
      }
    })

    if (!companyById.size) return records

    return records.map((record) => {
      const company = companyById.get(record.supplierId)
      if (!company) return record
      return {
        ...record,
        supplierCompany: company,
      }
    })
  } catch (error) {
    console.warn('[Inventory] Failed to load supplier companies from Supabase.', error)
    return records
  }
}

function supplierFilterId(value?: string | null): string {
  return normalizeSupplierLabel(value).toLowerCase()
}

function toDayBoundary(value: string, mode: 'start' | 'end'): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const target = mode === 'start' ? `${trimmed}T00:00:00` : `${trimmed}T23:59:59.999`
  const date = new Date(target)
  const time = date.getTime()
  return Number.isFinite(time) ? time : null
}

function arrivalMatchesDateRange(createdAt: string, start: string | null, end: string | null): boolean {
  if (!start && !end) return true
  const value = new Date(createdAt)
  const time = value.getTime()
  if (!Number.isFinite(time)) return true
  const startTime = start ? toDayBoundary(start, 'start') : null
  const endTime = end ? toDayBoundary(end, 'end') : null
  let minTime = startTime
  let maxTime = endTime
  if (minTime !== null && maxTime !== null && minTime > maxTime) {
    const tmp = minTime
    minTime = maxTime
    maxTime = tmp
  }
  if (minTime !== null && time < minTime) return false
  if (maxTime !== null && time > maxTime) return false
  return true
}

function extractMissingArrivalColumn(error: any): string | null {
  if (!error) return null
  const message = [error.message, error.details].filter(Boolean).join(' ')
  if (!message) return null
  if (error.code && error.code !== '42703' && !/column \".*\" does not exist/i.test(message)) return null
  const match = message.match(/column \"([^\"]+)\"/i)
  return match ? match[1] : null
}

function getArrivalStatusMeta(record: ArrivalRecord) {
  if (record.type === 'return') {
    return {
      label: ARRIVAL_TYPE_LABELS.return,
      icon: 'assignment_return',
      accent: ARRIVAL_TYPE_ACCENTS.return,
    }
  }
  const label = ARRIVAL_STAGE_LABELS[record.stage] ?? record.stage
  const icon = ARRIVAL_STAGE_ICONS[record.stage] ?? 'info'
  const accent = ARRIVAL_STAGE_ACCENTS[record.stage] ?? 'text-slate-600 ring-1 ring-slate-400/30'
  return { label, icon, accent }
}

function arrivalRecordToFormInitial(record: ArrivalRecord): ArrivalFormResult {
  return {
    id: record.id,
    type: record.type,
    stage: record.stage,
    productId: record.productId,
    depotQuantities: { ...record.depotQuantities },
    supplierId: record.supplierId,
    supplierName: record.supplierName,
    orderReference: record.orderReference,
    unitCost: record.unitCost,
    expectedDate: record.expectedDate ?? '',
    reason: record.reason ?? '',
    origin: record.origin ?? '',
    refundAmount: record.refundAmount ?? 0,
    totalQuantity: record.totalQuantity,
    costSupplierPrice: record.costSupplierPrice ?? 0,
    costInsurance: record.costInsurance ?? 0,
    costImportVat: record.costImportVat ?? 0,
    costLabFees: record.costLabFees ?? 0,
    costInternalTransport: record.costInternalTransport ?? 0,
    costDocumentation: record.costDocumentation ?? 0,
    costBankFees: record.costBankFees ?? 0,
    costCustomsDuties: record.costCustomsDuties ?? 0,
    costForwardingFees: record.costForwardingFees ?? 0,
    costMaritimeTransport: record.costMaritimeTransport ?? 0,
    costPackaging: record.costPackaging ?? 0,
    costUnits: record.costUnits ?? record.totalQuantity,
  }
}



type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
  editIconSymbol?: string
}

export function InventoryWindow({ open, openSignal = 0, onClose, editIconSymbol = 'draw' }: Props) {
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)
  const depots = useMemo(() => ([
    { id: 'global', label: 'Global', icon: 'public' },
    { id: 'sabaya', label: 'Sabaya', icon: 'inventory_2' },
    { id: 'charifa', label: 'Charifa Beauty', icon: 'storefront' },
    { id: 'consignations', label: 'Consignations', icon: 'assignment_return' },
    { id: 'shopifyCasa', label: 'Shopify Casa', icon: 'shopping_bag' },
    { id: 'shopifyTetouan', label: 'Shopify Tétouan', icon: 'shopping_bag' },
  ] as const), [])
  const [tab, setTab] = useState<(typeof depots)[number]['id']>('global')
  const topTabs = useMemo(() => ([
    { id: 'inventory', label: 'Stock' },
    { id: 'arrivals', label: 'Arrivages' },
    { id: 'moves', label: 'Mouvements' },
    { id: 'transfers', label: 'Transferts' },
  ] as const), [])
  const [topTab, setTopTab] = useState<(typeof topTabs)[number]['id']>('inventory')
  const [query, setQuery] = useState('')
  const [arrivalFiltersOpen, setArrivalFiltersOpen] = useState(false)
  const [arrivalFilters, setArrivalFilters] = useState<ArrivalFilters>(() => ({ ...DEFAULT_ARRIVAL_FILTERS }))
  const [arrivalQuickFilter, setArrivalQuickFilter] = useState<ArrivalQuickFilter>('all')
  const arrivalFiltersRef = useRef<HTMLDivElement | null>(null)
  const arrivalFilterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [arrivalFilterPopoverMetrics, setArrivalFilterPopoverMetrics] = useState<FilterButtonSnapshot | null>(null)
  const [transferFiltersOpen, setTransferFiltersOpen] = useState(false)
  const [transferFilters, setTransferFilters] = useState<TransferFilters>(() => ({ ...DEFAULT_TRANSFER_FILTERS }))
  const transferFiltersRef = useRef<HTMLDivElement | null>(null)
  const transferFilterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [transferFilterPopoverMetrics, setTransferFilterPopoverMetrics] = useState<FilterButtonSnapshot | null>(null)
  const [showTransferForm, setShowTransferForm] = useState(false)
  const [showArrivalForm, setShowArrivalForm] = useState(false)
  const [arrivals, setArrivals] = useState<ArrivalRecord[]>(() => readStoredArrivals())
  const [editingArrival, setEditingArrival] = useState<ArrivalRecord | null>(null)
  const [pendingDeletion, setPendingDeletion] = useState<ArrivalRecord | null>(null)
  const sidebarRef = useRef<HTMLElement | null>(null)
  const [sidebarRect, setSidebarRect] = useState<DOMRect | null>(null)
  const wallpaperTone = useWallpaperTone({ sampleRect: sidebarRect })
  const inactiveDepotClasses = wallpaperTone === 'dark' ? 'text-white hover:bg-white/20' : 'text-slate-500 hover:bg-white/25'

  const [transfers, setTransfers] = useState<TransferRecord[]>([])
  const [sales, setSales] = useState<SaleRecord[]>([])
  const [editingTransfer, setEditingTransfer] = useState<TransferRecord | null>(null)
  const [pendingTransferDeletion, setPendingTransferDeletion] = useState<TransferRecord | null>(null)
  const [movementFilter, setMovementFilter] = useState<MovementCardFilter>('all')
  const transferDepotOptions = useMemo(
    () => depots.filter((d) => d.id !== 'global').map((d) => ({ id: d.id, label: d.label })),
    [depots]
  )

  const fetchArrivalsFromSupabase = useCallback(async () => {
    const applyProductMetadata = (records: ArrivalRecord[]): ArrivalRecord[] => {
      const products = itemsRef.current
      if (!products.length) return records
      return records.map((record) => {
        const product = products.find((p) => p.id === record.productId)
        if (!product) return record
        const nextName = product.name || record.productName
        const nextCategory = product.category || record.productCategory
        if (nextName === record.productName && nextCategory === record.productCategory) {
          return record
        }
        return {
          ...record,
          productName: nextName,
          productCategory: nextCategory,
        }
      })
    }

    try {
      const { data, error } = await supabase
        .from('inventory_arrivals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(MAX_ARRIVAL_HISTORY)

      if (error) throw error

      if (data) {
        const mapped = data.map(mapSupabaseArrival)
        const withCompanies = await enrichArrivalSupplierCompanies(mapped)
        const enriched = applyProductMetadata(withCompanies)
        const sorted = enriched
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, MAX_ARRIVAL_HISTORY)
        setArrivals(sorted)
        return sorted
      }
    } catch (error) {
      console.error('[Inventory] Failed to fetch arrivals from Supabase', error)
      const fallback = readStoredArrivals()
      if (fallback.length) {
        const withCompanies = await enrichArrivalSupplierCompanies(fallback)
        const enriched = applyProductMetadata(withCompanies)
        setArrivals(enriched)
        return enriched
      }
    }
    return [] as ArrivalRecord[]
  }, [])
  const closeArrivalForm = useCallback(() => {
    setShowArrivalForm(false)
    setEditingArrival(null)
  }, [])

  type Product = {
    id: string
    name: string
    shopify_name?: string
    barcode?: string
    category?: string
    price?: number
    cost?: number
    image?: string
    alerts?: Record<string, number>
  }
  const [items, setItems] = useState<Product[]>([])
  const remoteProductsRef = useRef<Product[]>([])
  const itemsRef = useRef<Product[]>([])
  const unsupportedArrivalColumnsRef = useRef<Set<string>>(new Set())

  const fetchTransfersFromSupabase = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('inventory_transfers')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) throw error

      if (data) {
        const mapped = (data as SupabaseTransferRow[]).map((row) =>
          mapSupabaseTransfer(row, itemsRef.current)
        )
        setTransfers(mapped)
        return mapped
      }
    } catch (error) {
      console.error('[Inventory] Failed to fetch transfers from Supabase', error)
    }
    return [] as TransferRecord[]
  }, [])

  const fetchSalesFromSupabase = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('sales')
        .select('id,sale_date,depot_id')
        .order('sale_date', { ascending: false })
        .limit(MAX_SALE_HISTORY)

      if (error) throw error

      const saleRows = (data ?? []) as SupabaseSaleRow[]
      if (!saleRows.length) {
        setSales([])
        return []
      }

      const saleIds = saleRows.map((row) => row.id).filter(Boolean)
      let saleLines: SupabaseSaleLineRow[] = []

      if (saleIds.length) {
        for (let idx = 0; idx < saleIds.length; idx += SALE_LINES_CHUNK_SIZE) {
          const chunk = saleIds.slice(idx, idx + SALE_LINES_CHUNK_SIZE)
          const { data: chunkData, error: chunkError } = await supabase
            .from('sale_lines')
            .select('id,sale_id,product_id,product_name,quantity')
            .in('sale_id', chunk)
          if (chunkError) throw chunkError
          if (chunkData) {
            saleLines = saleLines.concat(chunkData as SupabaseSaleLineRow[])
          }
        }
      }

      const linesBySale = new Map<string, SupabaseSaleLineRow[]>()
      saleLines.forEach((line) => {
        const saleId = line.sale_id ?? ''
        if (!saleId) return
        const existing = linesBySale.get(saleId)
        if (existing) {
          existing.push(line)
        } else {
          linesBySale.set(saleId, [line])
        }
      })

      const records: SaleRecord[] = []

      saleRows.forEach((sale) => {
        const saleId = sale.id
        if (!saleId) return
        const createdAt = sale.sale_date ?? new Date().toISOString()
        const depotId = sale.depot_id ?? 'global'
        const lines = linesBySale.get(saleId) ?? []
        lines.forEach((line, lineIndex) => {
          const quantity = toPositiveInteger(line.quantity)
          if (quantity <= 0) return
          const productId = line.product_id ?? ''
          const productName = line.product_name ?? ''
          const recordId = line.id ?? `${saleId}-${lineIndex}`
          records.push({
            id: recordId,
            saleId,
            createdAt,
            productId,
            productName,
            quantity,
            depotId,
          })
        })
      })

      const sorted = records.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      setSales(sorted)
      return sorted
    } catch (error) {
      console.error('[Inventory] Failed to fetch sales from Supabase', error)
      setSales([])
      return []
    }
  }, [])

  const persistArrivalStockDelta = useCallback(
    async (arrival: ArrivalFormResult) => {
      if (!arrival?.productId) return
      const previousRecord = arrival.id ? arrivals.find((record) => record.id === arrival.id) : undefined
      const previousValidated = previousRecord?.stage === 'validated'
      const nextValidated = arrival.stage === 'validated'
      if (!previousValidated && !nextValidated) return

      const depotIds = new Set<string>()
      Object.keys(previousRecord?.depotQuantities ?? {}).forEach((id) => depotIds.add(id))
      Object.keys(arrival.depotQuantities ?? {}).forEach((id) => depotIds.add(id))
      if (!depotIds.size) return

      let stockRow: any = null
      let stockError: any = null
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const columns = inventoryDepotCostSupportRef.current
          ? 'product_id,product_name,product_category,sale_price,depot_quantities,depot_alerts,depot_costs,total_quantity,unit_cost,total_cost'
          : 'product_id,product_name,product_category,sale_price,depot_quantities,depot_alerts,total_quantity,unit_cost,total_cost'
        const response = await supabase
          .from('inventory_stock')
          .select(columns)
          .eq('product_id', arrival.productId)
          .maybeSingle()
        stockRow = response.data
        stockError = response.error
        if (stockError && stockError.code === '42703' && inventoryDepotCostSupportRef.current) {
          inventoryDepotCostSupportRef.current = false
          continue
        }
        break
      }

      if (stockError) {
        console.warn('[Inventory] Impossible de lire inventory_stock avant mise à jour', stockError)
        return
      }

      const depotMap: Record<string, number> = {}
      if (stockRow?.depot_quantities && typeof stockRow.depot_quantities === 'object') {
        Object.entries(stockRow.depot_quantities as Record<string, number>).forEach(([key, value]) => {
          depotMap[key] = typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0
        })
      }
      depots.forEach((depot) => {
        if (depot.id === 'global') return
        if (!(depot.id in depotMap)) depotMap[depot.id] = 0
      })

      let netDelta = 0
      depotIds.forEach((depotId) => {
        const prevValue = previousValidated ? Number(previousRecord?.depotQuantities?.[depotId] ?? 0) : 0
        const nextValue = nextValidated ? Number(arrival.depotQuantities?.[depotId] ?? 0) : 0
        const delta = roundQuantity(nextValue - prevValue)
        if (!delta) return
        depotMap[depotId] = roundQuantity((depotMap[depotId] ?? 0) + delta)
        netDelta = roundQuantity(netDelta + delta)
      })

      const existingDepotQuantities =
        (stockRow?.depot_quantities && typeof stockRow.depot_quantities === 'object'
          ? (stockRow.depot_quantities as Record<string, number>)
          : {}) ?? {}
      const existingDepotCosts =
        inventoryDepotCostSupportRef.current &&
        stockRow?.depot_costs &&
        typeof stockRow.depot_costs === 'object'
          ? (stockRow.depot_costs as Record<string, number>)
          : {}
      const nextDepotCosts: Record<string, number> = {}
      let aggregatedTotalCost = 0
      const referencedDepots = new Set<string>([
        ...Object.keys(existingDepotQuantities),
        ...Array.from(depotIds),
      ])
      depots.forEach((depot) => {
        if (depot.id === 'global') return
        referencedDepots.add(depot.id)
      })

      referencedDepots.forEach((depotId) => {
        const prevStockQty = Number(existingDepotQuantities[depotId] ?? 0)
        const prevUnitCost = Number(
          existingDepotCosts[depotId] ??
            (typeof stockRow?.unit_cost === 'number' ? stockRow.unit_cost : 0)
        )
        const prevTotalCostDepot = roundQuantity(
          Math.max(prevStockQty, 0) * (Number.isFinite(prevUnitCost) ? prevUnitCost : 0)
        )
        const prevArrivalValue = previousValidated ? Number(previousRecord?.depotQuantities?.[depotId] ?? 0) : 0
        const nextArrivalValue = nextValidated ? Number(arrival.depotQuantities?.[depotId] ?? 0) : 0
        const delta = roundQuantity(nextArrivalValue - prevArrivalValue)

        let newTotalCostDepot = prevTotalCostDepot
        if (delta !== 0) {
          const appliedUnitCost =
            delta > 0
              ? (Number.isFinite(arrival.unitCost) ? arrival.unitCost : prevUnitCost)
              : prevUnitCost
          newTotalCostDepot = roundQuantity(
            prevTotalCostDepot + delta * (Number.isFinite(appliedUnitCost) ? (appliedUnitCost as number) : 0)
          )
        }

        const newQty = Math.max(0, roundQuantity(prevStockQty + delta))
        let newUnitCost = newQty > 0 ? roundQuantity(newTotalCostDepot / newQty) : 0
        if (newQty <= 0) {
          newTotalCostDepot = 0
          newUnitCost = 0
        }
        aggregatedTotalCost += newTotalCostDepot
        nextDepotCosts[depotId] = newUnitCost
        depotMap[depotId] = roundQuantity(newQty)
      })

      const totalQuantity = roundQuantity(
        Object.values(depotMap).reduce((sum, qty) => sum + (Number.isFinite(qty) ? qty : 0), 0)
      )
      const product = items.find((p) => p.id === arrival.productId)
      const inputUnitCost = Number.isFinite(arrival.unitCost) ? arrival.unitCost : null
      const totalCost = roundQuantity(aggregatedTotalCost)
      let unitCost = typeof stockRow?.unit_cost === 'number' ? stockRow.unit_cost : null
      if (totalQuantity > 0) {
        const base = totalCost !== 0 ? totalCost / totalQuantity : inputUnitCost ?? null
        unitCost = base !== null ? roundQuantity(base) : unitCost
      } else if (inputUnitCost !== null) {
        unitCost = inputUnitCost
      }

      const payload = {
        product_id: arrival.productId,
        product_name: product?.name ?? stockRow?.product_name ?? previousRecord?.productName ?? '',
        product_category: product?.category ?? stockRow?.product_category ?? previousRecord?.productCategory ?? null,
        sale_price: product?.price ?? stockRow?.sale_price ?? null,
        depot_quantities: depotMap,
        depot_alerts: stockRow?.depot_alerts ?? product?.alerts ?? null,
        depot_costs: nextDepotCosts,
        total_quantity: totalQuantity,
        unit_cost: unitCost ?? 0,
        total_cost: totalCost,
        updated_at: new Date().toISOString(),
      }

      if (!inventoryDepotCostSupportRef.current) {
        delete (payload as any).depot_costs
      }

      const { error } = await supabase.from('inventory_stock').upsert([payload], { onConflict: 'product_id' })
      if (error) {
        console.error('[Inventory] Échec de la mise à jour du stock pour l’arrivage', error)
      }
    },
    [arrivals, depots, items]
  )

  const adjustStocksForTransfer = useCallback(
    (record: TransferRecord, mode: 'apply' | 'revert') => {
      if (!record.productId || !record.fromDepot || !record.toDepot) return
      if (!(Number.isFinite(record.quantity) && record.quantity > 0)) return
      const fromDepotId = record.fromDepot as DepotId
      const toDepotId = record.toDepot as DepotId
      if (!depots.some((depot) => depot.id === fromDepotId) || !depots.some((depot) => depot.id === toDepotId)) {
        return
      }
      setStocks((prev) => {
        const next: Stocks = { ...prev }
        const productMap = { ...(next[record.productId] ?? {}) }
        const buildEntry = (entry?: StockData): StockData => ({
          quantity: entry?.quantity ?? 0,
          unit_cost: entry?.unit_cost ?? 0,
          total_cost: entry?.total_cost ?? 0,
          stock_alert: entry?.stock_alert ?? null,
          sale_price: entry?.sale_price ?? null,
        })
        const fromEntry = buildEntry(productMap[fromDepotId])
        const toEntry = buildEntry(productMap[toDepotId])

        const fromDelta = mode === 'apply' ? -record.quantity : record.quantity
        const toDelta = mode === 'apply' ? record.quantity : -record.quantity

        const nextFromQuantity = Math.max(0, fromEntry.quantity + fromDelta)
        const nextToQuantity = Math.max(0, toEntry.quantity + toDelta)

        fromEntry.quantity = nextFromQuantity
        toEntry.quantity = nextToQuantity
        fromEntry.total_cost = (fromEntry.unit_cost ?? 0) * nextFromQuantity
        toEntry.total_cost = (toEntry.unit_cost ?? 0) * nextToQuantity

        productMap[fromDepotId] = fromEntry
        productMap[toDepotId] = toEntry
        next[record.productId] = productMap
        stocksRef.current = next
        return next
      })
    }, [depots]
  )

  const buildArrivalDbPayload = useCallback((payload: Record<string, unknown>) => {
    const skip = unsupportedArrivalColumnsRef.current
    const result: Record<string, unknown> = {}
    Object.entries(payload).forEach(([key, value]) => {
      if (!skip.has(key)) {
        result[key] = value
      }
    })
    return result
  }, [])

  const markUnsupportedArrivalColumn = useCallback((column: string): boolean => {
    if (!column) return false
    const skip = unsupportedArrivalColumnsRef.current
    if (skip.has(column)) return false
    skip.add(column)
    console.warn(`[Inventory] Colonne Supabase indisponible (${column}), nouvelle tentative sans ce champ.`)
    return true
  }, [])

  // Stock data from Supabase inventory_stock table
  type DepotId = (typeof depots)[number]['id']
  type StockData = {
    quantity: number
    unit_cost: number
    total_cost: number
    stock_alert: number | null
    sale_price: number | null
  }
  type Stocks = Record<string, Partial<Record<DepotId, StockData>>>
  const [stocks, setStocks] = useState<Stocks>({})
  const stocksRef = useRef<Stocks>({})
  const inventoryDepotCostSupportRef = useRef(true)
  const [isFullscreen, setIsFullscreen] = useState(false)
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
  const {
    scrollRef,
    trackRef,
    scrollMetrics,
    scrollbarActive,
    draggingScrollbar,
    hoveringScrollbar,
    handleScroll,
    handleTrackPointerEnter,
    handleTrackPointerLeave,
    handleThumbPointerDown,
  } = useMacScrollbar({
    dependencies: [
      items,
      topTab,
      isFullscreen,
      arrivals.length,
      tab,
      query,
      arrivalFilters.startDate ?? '',
      arrivalFilters.endDate ?? '',
      arrivalFilters.stages.join('|'),
      arrivalFilters.types.join('|'),
      arrivalFilters.suppliers.join('|'),
    ],
  })

  function mapRow(row: any): Product {
    const alerts = typeof row?.stock_alerts === 'object' && row.stock_alerts ? row.stock_alerts : undefined
    const toNum = (v: any) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() ? Number(v) : undefined))
    const resolvePriceSource = () => {
      if (row?.price !== undefined) return row.price
      if (row?.price_ttc !== undefined) return row.price_ttc
      return undefined
    }
    const resolveImageSource = () => {
      if (row?.image !== undefined) return row.image
      if (row?.image_url !== undefined) return row.image_url
      return undefined
    }
    return {
      id: String(row?.id ?? Date.now()),
      name: String(row?.name ?? ''),
      barcode: row?.barcode ?? undefined,
      category: row?.category ?? undefined,
      price: toNum(resolvePriceSource()),
      cost: toNum(row?.cost),
      image: resolveImageSource() ?? undefined,
      alerts: alerts ?? undefined,
    }
  }

  const PRODUCT_COLUMN_VARIANTS = [
    'id,name,barcode,category,price_ttc,image_url,stock_alerts',
    'id,name,barcode,category,price,image,stock_alerts',
  ] as const

  const isMissingColumnError = (error: unknown) => {
    if (!error || typeof error !== 'object') return false
    return (error as { code?: string }).code === '42703'
  }

  const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

  const normalizeName = (value?: string, fallback?: string) => {
    const normalized = (value ?? '').toString().trim()
    if (normalized) return normalized
    return (fallback ?? '').toString().trim()
  }

  const readLocalCatalog = (): Product[] => {
    try {
      const raw = localStorage.getItem('catalog_products_v1')
      if (!raw) return []
      const arr = JSON.parse(raw)
      if (!Array.isArray(arr)) return []
      return arr.map(mapRow)
    } catch {
      return []
    }
  }

  const mergeProductLists = (primary: Product[], secondary: Product[]): Product[] => {
    if (!secondary.length) return primary
    const byId = new Map<string, Product>()
    primary.forEach((product) => {
      if (!byId.has(product.id)) byId.set(product.id, product)
    })
    secondary.forEach((candidate) => {
      const existing = byId.get(candidate.id)
      if (!existing) {
        // Retain only local drafts (non-UUID ids) when a remote fetch succeeded
        if (!isUuid(candidate.id)) byId.set(candidate.id, candidate)
        return
      }
      byId.set(candidate.id, {
        ...candidate,
        ...existing,
        name: normalizeName(existing.name, candidate.name),
        barcode: existing.barcode ?? candidate.barcode,
        category: existing.category ?? candidate.category,
        price: existing.price ?? candidate.price,
        cost: existing.cost ?? candidate.cost,
        image: existing.image ?? candidate.image,
        alerts: existing.alerts ?? candidate.alerts,
      })
    })
    return Array.from(byId.values())
  }

  useEffect(() => {
    if (!open) return
    ;(async () => {
      const localProducts = readLocalCatalog()
      try {
        let remoteProducts: Product[] = []
        let fetchError: unknown = null
        for (const columns of PRODUCT_COLUMN_VARIANTS) {
          const { data, error } = await supabase
            .from('products')
            .select(columns)
            .order('created_at', { ascending: false })
            .limit(200)
          if (error) {
            fetchError = error
            if (isMissingColumnError(error)) {
              continue
            }
            throw error
          }
          remoteProducts = (data || []).map(mapRow)
          break
        }
        if (!remoteProducts.length && fetchError) {
          throw fetchError
        }
        remoteProductsRef.current = remoteProducts
        const merged = mergeProductLists(remoteProducts, localProducts)
        console.debug('[Inventory] remote count', remoteProducts.length, 'local count', localProducts.length, 'merged count', merged.length)
        setItems(merged.length ? merged : localProducts)
      } catch (error) {
        console.warn('[Inventory] Failed to load catalog products from Supabase', error)
        if (localProducts.length) {
          setItems(localProducts)
        }
      }
    })()
  }, [open])

  useEffect(() => {
    if (!open) return
    const syncFromLocal = () => {
      const localProducts = readLocalCatalog()
      const merged = mergeProductLists(remoteProductsRef.current, localProducts)
      if (merged.length) {
        setItems(merged)
      } else if (localProducts.length) {
        setItems(localProducts)
      }
    }
    syncFromLocal()
    window.addEventListener('catalog-products:updated', syncFromLocal)
    return () => window.removeEventListener('catalog-products:updated', syncFromLocal)
  }, [open])

  useEffect(() => {
    if (!open) return
    console.debug('[Inventory] items now', items.map((item) => item.name))
  }, [items, open])

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    if (!open) return
    fetchArrivalsFromSupabase()
  }, [open, openSignal, fetchArrivalsFromSupabase])

  useEffect(() => {
    if (!open) return
    fetchTransfersFromSupabase()
  }, [open, openSignal, fetchTransfersFromSupabase])

  useEffect(() => {
    if (!open) return
    fetchSalesFromSupabase()
  }, [open, openSignal, fetchSalesFromSupabase])

  useEffect(() => {
    if (!open) return
    setTransfers((prev) => {
      if (!prev.length) return prev
      let changed = false
      const next = prev.map((record) => {
        const product = items.find((p) => p.id === record.productId)
        if (!product) return record
        const nextName = product.name || record.productName
        const nextCategory = product.category ?? record.productCategory
        if (nextName === record.productName && nextCategory === record.productCategory) {
          return record
        }
        changed = true
        return {
          ...record,
          productName: nextName,
          productCategory: nextCategory,
        }
      })
      return changed ? next : prev
    })
  }, [items, open])

  useEffect(() => {
    if (!sales.length) return
    if (!items.length) return
    const byId = new Map(items.map((item) => [item.id, item]))
    setSales((prev) => {
      if (!prev.length) return prev
      let changed = false
      const next = prev.map((record) => {
        if (!record.productId) return record
        const product = byId.get(record.productId)
        if (!product) return record
        const nextName = product.name || record.productName
        const nextCategory = product.category ?? record.productCategory
        if (nextName === record.productName && nextCategory === record.productCategory) {
          return record
        }
        changed = true
        return {
          ...record,
          productName: nextName,
          productCategory: nextCategory,
        }
      })
      return changed ? next : prev
    })
  }, [items, sales.length])

  useEffect(() => {
    if (topTab !== 'moves') {
      setMovementFilter('all')
    }
  }, [topTab])

  // Fetch stock data from Supabase inventory_stock table
  const fetchStockFromSupabase = useCallback(async () => {
    try {
      let includeDepotCosts = inventoryDepotCostSupportRef.current
      let rows: any[] | null = null
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const columns = includeDepotCosts
          ? 'product_id, depot_quantities, depot_alerts, depot_costs, unit_cost, total_cost, sale_price'
          : 'product_id, depot_quantities, depot_alerts, unit_cost, total_cost, sale_price'
        const { data, error } = await supabase.from('inventory_stock').select(columns).order('product_id')
        if (error) {
          if (error.code === '42703' && includeDepotCosts) {
            inventoryDepotCostSupportRef.current = false
            includeDepotCosts = false
            continue
          }
          throw error
        }
        rows = data ?? []
        break
      }

      if (rows) {
        const stockMap: Stocks = {}
        rows.forEach((row) => {
          const productId = row.product_id
          const depotQuantities = (row.depot_quantities || {}) as Record<string, number>
          const depotAlerts = (row.depot_alerts || {}) as Record<string, number>
          const depotCosts =
            row.depot_costs && typeof row.depot_costs === 'object' ? (row.depot_costs as Record<string, number>) : {}

          if (!stockMap[productId]) stockMap[productId] = {}

          const depotEntries = Object.entries(depotQuantities).map(([depotId, quantity]) => {
            return [depotId, typeof quantity === 'number' && Number.isFinite(quantity) ? quantity : 0] as const
          })

          const totalQuantity = depotEntries.reduce((sum, [, qty]) => sum + qty, 0)
          const rawTotalCost = typeof row.total_cost === 'number' && Number.isFinite(row.total_cost) ? row.total_cost : null
          const rawUnitCost = typeof row.unit_cost === 'number' && Number.isFinite(row.unit_cost) ? row.unit_cost : null
          const fallbackUnitCost =
            rawUnitCost ?? (totalQuantity > 0 && rawTotalCost !== null ? rawTotalCost / totalQuantity : 0)
          const salePrice = typeof row.sale_price === 'number' && Number.isFinite(row.sale_price) ? row.sale_price : null

          for (const [depotId, quantity] of depotEntries) {
            const perDepotUnitCost =
              typeof depotCosts[depotId] === 'number' && Number.isFinite(depotCosts[depotId])
                ? depotCosts[depotId]
                : fallbackUnitCost
            const perDepotTotalCost = quantity * perDepotUnitCost
            stockMap[productId][depotId as DepotId] = {
              quantity,
              unit_cost: perDepotUnitCost,
              total_cost: perDepotTotalCost,
              stock_alert: typeof depotAlerts[depotId] === 'number' ? depotAlerts[depotId] : null,
              sale_price: salePrice,
            }
          }
        })
        setStocks(stockMap)
      }
    } catch (error) {
      console.error('[Inventory] Failed to fetch stock from Supabase', error)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    fetchStockFromSupabase()
  }, [open, openSignal, fetchStockFromSupabase])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(ARRIVALS_STORAGE_KEY, JSON.stringify(arrivals))
    } catch {
      /* ignore quota/storage errors */
    }
  }, [arrivals])

  useEffect(() => {
    stocksRef.current = stocks
  }, [stocks])

  const depotLabelMap = useMemo(() => {
    const map = new Map<string, string>()
    depots.forEach((depot) => {
      map.set(depot.id, depot.label)
    })
    return map
  }, [depots])

  const depotLabel = useMemo(() => depotLabelMap.get(tab) ?? '', [tab, depotLabelMap])
  const headerCellBase = 'h-10 align-middle text-center font-semibold text-slate-700/90'

  const arrivalsForDepot = useMemo(() => {
    if (!arrivals.length) return []
    if (tab === 'global') return arrivals
    return arrivals.filter((record) => (record.depotQuantities?.[tab as string] ?? 0) > 0)
  }, [arrivals, tab])

  const arrivalSummary = useMemo(() => {
    const totals = {
      returns: 0,
      draft: 0,
      order: 0,
      deposit: 0,
      paid: 0,
      validated: 0,
    }
    arrivalsForDepot.forEach((record) => {
      if (record.type === 'return') totals.returns += 1
      if (record.stage === 'draft') totals.draft += 1
      if (record.stage === 'ordered') totals.order += 1
      if (record.stage === 'deposit') totals.deposit += 1
      if (record.stage === 'paid') totals.paid += 1
      if (record.stage === 'validated') totals.validated += 1
    })
    return totals
  }, [arrivalsForDepot])

  const arrivalCards = useMemo(
    () => [
      {
        id: 'returns',
        label: 'Retours',
        icon: 'assignment_return',
        iconClass: 'text-red-600',
        valueClass: 'text-red-600',
        value: formatFr(arrivalSummary.returns, 0),
        filter: 'returns' as ArrivalQuickFilter,
      },
      {
        id: 'draft',
        label: 'Brouillons',
        icon: 'note',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(arrivalSummary.draft, 0),
        filter: 'draft' as ArrivalQuickFilter,
      },
      {
        id: 'order',
        label: 'Commandes',
        icon: 'shopping_cart',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(arrivalSummary.order, 0),
        filter: 'ordered' as ArrivalQuickFilter,
      },
      {
        id: 'deposit',
        label: 'Avances',
        icon: 'payments',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(arrivalSummary.deposit, 0),
        filter: 'deposit' as ArrivalQuickFilter,
      },
      {
        id: 'paid',
        label: 'Payées',
        icon: 'credit_score',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(arrivalSummary.paid, 0),
        filter: 'paid' as ArrivalQuickFilter,
      },
      {
        id: 'validated',
        label: 'Validées',
        icon: 'task_alt',
        iconClass: 'text-emerald-600',
        valueClass: 'text-emerald-600',
        value: formatFr(arrivalSummary.validated, 0),
        filter: 'validated' as ArrivalQuickFilter,
      },
    ],
    [arrivalSummary]
  )

  const transfersForDepot = useMemo(() => {
    if (!transfers.length) return [] as TransferRecord[]
    if (tab === 'global') return transfers
    return transfers.filter((record) => record.fromDepot === tab || record.toDepot === tab)
  }, [transfers, tab])

  const arrivalStageOptions = useMemo(() => {
    const present = new Set<ArrivalStage>()
    arrivalsForDepot.forEach((record) => present.add(record.stage))
    return ARRIVAL_STAGE_ORDER.filter((stage) => present.has(stage)).map((stage) => ({
      id: stage,
      label: ARRIVAL_STAGE_LABELS[stage] ?? stage,
    }))
  }, [arrivalsForDepot])

  const arrivalTypeOptions = useMemo(() => {
    const present = new Set<ArrivalType>()
    arrivalsForDepot.forEach((record) => present.add(record.type))
    return ARRIVAL_TYPES.filter((type) => present.has(type)).map((type) => ({
      id: type,
      label: ARRIVAL_TYPE_LABELS[type] ?? type,
    }))
  }, [arrivalsForDepot])

  const arrivalSupplierOptions = useMemo(() => {
    if (!arrivalsForDepot.length) return [] as Array<{ id: string; label: string }>
    const map = new Map<string, string>()
    arrivalsForDepot.forEach((record) => {
      const label = resolveArrivalSupplierLabel(record)
      const id = supplierFilterId(label)
      if (!map.has(id)) map.set(id, label)
    })
    return Array.from(map.entries())
      .sort((a, b) => a[1].localeCompare(b[1], 'fr', { sensitivity: 'base', numeric: true }))
      .map(([id, label]) => ({ id, label }))
  }, [arrivalsForDepot])

  const transferStatusOptions = useMemo(
    () =>
      (Object.entries(TRANSFER_STATUS_LABELS) as Array<[TransferStatus, string]>).map(([id, label]) => ({
        id,
        label,
      })),
    []
  )

  const transferFromDepotOptions = useMemo(() => {
    if (!transfersForDepot.length) return [] as Array<{ id: string; label: string }>
    const set = new Set<string>()
    transfersForDepot.forEach((record) => {
      if (record.fromDepot) set.add(record.fromDepot)
    })
    return Array.from(set)
      .map((id) => ({ id, label: depotLabelMap.get(id) ?? id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base', numeric: true }))
  }, [transfersForDepot, depotLabelMap])

  const transferToDepotOptions = useMemo(() => {
    if (!transfersForDepot.length) return [] as Array<{ id: string; label: string }>
    const set = new Set<string>()
    transfersForDepot.forEach((record) => {
      if (record.toDepot) set.add(record.toDepot)
    })
    return Array.from(set)
      .map((id) => ({ id, label: depotLabelMap.get(id) ?? id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base', numeric: true }))
  }, [transfersForDepot, depotLabelMap])

  const activeArrivalFiltersCount = useMemo(() => {
    const base =
      arrivalFilters.stages.length +
      arrivalFilters.types.length +
      arrivalFilters.suppliers.length
    const dateCount = (arrivalFilters.startDate ? 1 : 0) + (arrivalFilters.endDate ? 1 : 0)
    return base + dateCount
  }, [arrivalFilters])

  const hasActiveArrivalFilters = activeArrivalFiltersCount > 0

  const arrivalFilterButtonClassName = `inline-flex items-center gap-1 h-7 px-3 rounded-2xl border text-[12px] transition-colors ${
    arrivalFiltersOpen || hasActiveArrivalFilters
      ? 'border-blue-400 bg-white text-blue-600 shadow-sm'
      : 'border-slate-300 bg-white/80 text-slate-900 shadow-sm hover:bg-white'
  }`

  const activeTransferFiltersCount = useMemo(() => {
    const base =
      transferFilters.statuses.length +
      transferFilters.fromDepots.length +
      transferFilters.toDepots.length
    const dateCount = (transferFilters.startDate ? 1 : 0) + (transferFilters.endDate ? 1 : 0)
    return base + dateCount
  }, [transferFilters])

  const hasActiveTransferFilters = activeTransferFiltersCount > 0

  const transferFilterButtonClassName = `inline-flex items-center gap-1 h-7 px-3 rounded-2xl border text-[12px] transition-colors ${
    transferFiltersOpen || hasActiveTransferFilters
      ? 'border-blue-400 bg-white text-blue-600 shadow-sm'
      : 'border-slate-300 bg-white/80 text-slate-900 shadow-sm hover:bg-white'
  }`

  const pillBaseClass =
    'rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all duration-200 ease-out shadow-[0_2px_6px_rgba(15,23,42,0.08)] backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'

  const listButtonBaseClass =
    'flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-[13px] font-medium transition-all duration-200 ease-out shadow-[0_1px_4px_rgba(15,23,42,0.08)] bg-white/80 backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'

  const arrivalDateInputsRef = useRef<Record<'startDate' | 'endDate', HTMLInputElement | null>>({
    startDate: null,
    endDate: null,
  })

  const transferDateInputsRef = useRef<Record<'startDate' | 'endDate', HTMLInputElement | null>>({
    startDate: null,
    endDate: null,
  })

  const openArrivalDatePicker = useCallback((key: 'startDate' | 'endDate') => {
    const target = arrivalDateInputsRef.current[key]
    if (!target) return
    if (typeof (target as any).showPicker === 'function') {
      try {
        ;(target as any).showPicker()
        return
      } catch (error) {
        // Some browsers throw when showPicker is called while hidden; fall back below.
      }
    }
    target.focus()
    target.click()
  }, [])

  const openTransferDatePicker = useCallback((key: 'startDate' | 'endDate') => {
    const target = transferDateInputsRef.current[key]
    if (!target) return
    if (typeof (target as any).showPicker === 'function') {
      try {
        ;(target as any).showPicker()
        return
      } catch (error) {
        // Some browsers may throw if showPicker is not available in the current context.
      }
    }
    target.focus()
    target.click()
  }, [])

  const renderDateField = (
    key: 'startDate' | 'endDate',
    labelText: string,
    value: string | null
  ) => {
    const hasValue = Boolean(value)
    const formattedValue = (() => {
      if (!value) return null
      const parsed = new Date(value)
      if (Number.isNaN(parsed.getTime())) return value
      return new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(parsed)
    })()

    const overlayTextClass = hasValue ? 'text-slate-700' : 'text-slate-400'

    return (
      <div className="space-y-2" key={key}>
        <p className="text-center text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">
          {labelText}
        </p>
        <div className="relative mx-auto">
          <input
            type="date"
            aria-label={`Choisir la date de ${labelText.toLowerCase()}`}
            ref={(node) => {
              arrivalDateInputsRef.current[key] = node
            }}
            className="peer inline-flex min-w-[150px] max-w-[150px] appearance-none rounded-[22px] border border-slate-200/80 bg-white/95 py-3 pr-12 text-[13px] font-medium tracking-wide text-transparent shadow-[0_16px_48px_-34px_rgba(15,23,42,0.5)] transition-all duration-200 ease-out hover:border-blue-200 hover:shadow-[0_20px_56px_-36px_rgba(59,130,246,0.45)] focus:border-blue-300 focus:outline-none focus:shadow-[0_22px_60px_-36px_rgba(59,130,246,0.5)] [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-clear-button]:hidden"
            value={value ?? ''}
            onChange={(e) => updateArrivalDate(key, e.target.value)}
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 pl-0 pr-2">
            <button
              type="button"
              onClick={() => openArrivalDatePicker(key)}
              className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-blue-50 text-blue-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] ring-1 ring-blue-100 transition-colors duration-150 hover:bg-blue-100"
              aria-label={`Ouvrir le calendrier pour ${labelText.toLowerCase()}`}
            >
              <span className="msr msr-thin text-[17px] leading-none">calendar_month</span>
            </button>
            <span className={`text-[13px] font-medium ${overlayTextClass}`}>
              {formattedValue ?? 'jj/mm/aaaa'}
            </span>
          </div>
          {hasValue && (
            <button
              type="button"
              onClick={() => updateArrivalDate(key, '')}
              className="absolute -top-6 right-[0.375rem] inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-200/80 text-slate-400 transition-colors duration-150 hover:bg-red-50 hover:text-red-500"
              aria-label={`Effacer la date de ${labelText.toLowerCase()}`}
            >
              <span className="msr msr-thin text-[9px] leading-none">close</span>
            </button>
          )}
        </div>
      </div>
    )
  }

  const renderTransferDateField = (
    key: 'startDate' | 'endDate',
    labelText: string,
    value: string | null
  ) => {
    const hasValue = Boolean(value)
    const formattedValue = (() => {
      if (!value) return null
      const parsed = new Date(value)
      if (Number.isNaN(parsed.getTime())) return value
      return new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(parsed)
    })()
    const overlayTextClass = hasValue ? 'text-slate-700' : 'text-slate-400'

    return (
      <div className="space-y-2" key={`transfer-${key}`}>
        <p className="text-center text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">
          {labelText}
        </p>
        <div className="relative mx-auto">
          <input
            type="date"
            aria-label={`Choisir la date de ${labelText.toLowerCase()}`}
            ref={(node) => {
              transferDateInputsRef.current[key] = node
            }}
            className="peer inline-flex min-w-[138px] max-w-[138px] appearance-none rounded-[22px] border border-slate-200/80 bg-white/95 py-3 pr-12 text-[13px] font-medium tracking-wide text-transparent shadow-[0_16px_48px_-34px_rgba(15,23,42,0.5)] transition-all duration-200 ease-out hover:border-blue-200 hover:shadow-[0_20px_56px_-36px_rgba(59,130,246,0.45)] focus:border-blue-300 focus:outline-none focus:shadow-[0_22px_60px_-36px_rgba(59,130,246,0.5)] [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-clear-button]:hidden"
            value={value ?? ''}
            onChange={(e) => updateTransferDate(key, e.target.value)}
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 pl-0 pr-2">
            <button
              type="button"
              onClick={() => openTransferDatePicker(key)}
              className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-blue-50 text-blue-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] ring-1 ring-blue-100 transition-colors duration-150 hover:bg-blue-100"
              aria-label={`Ouvrir le calendrier pour ${labelText.toLowerCase()}`}
            >
              <span className="msr msr-thin text-[17px] leading-none">calendar_month</span>
            </button>
            <span className={`text-[13px] font-medium ${overlayTextClass}`}>
              {formattedValue ?? 'jj/mm/aaaa'}
            </span>
          </div>
          {hasValue && (
            <button
              type="button"
              onClick={() => updateTransferDate(key, '')}
              className="absolute -top-6 right-[0.375rem] inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-200/80 text-slate-400 transition-colors duration-150 hover:bg-red-50 hover:text-red-500"
              aria-label={`Effacer la date de ${labelText.toLowerCase()}`}
            >
              <span className="msr msr-thin text-[9px] leading-none">close</span>
            </button>
          )}
        </div>
      </div>
    )
  }

  const updateArrivalFilterPopoverCoords = useCallback(() => {
    if (typeof window === 'undefined') return
    const anchorEl = arrivalFiltersRef.current
    if (!anchorEl) return
    const anchor = anchorEl.getBoundingClientRect()
    const button = anchorEl.querySelector('button') as HTMLButtonElement | null
    let buttonStyles: FilterButtonSnapshot['buttonStyles'] = null
    let badgeStyles: FilterButtonSnapshot['badgeStyles'] = null
    let buttonBox: FilterButtonSnapshot['buttonBox'] | null = null
    let buttonScale: FilterButtonSnapshot['buttonScale'] | null = null
    if (button) {
      const computed = window.getComputedStyle(button)
      const icon = button.querySelector('svg') as SVGElement | null
      const iconComputed = icon ? window.getComputedStyle(icon) : null
      buttonStyles = {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        gap: (computed as any).columnGap || computed.gap,
        paddingTop: computed.paddingTop,
        paddingBottom: computed.paddingBottom,
        paddingLeft: computed.paddingLeft,
        paddingRight: computed.paddingRight,
        borderRadius: computed.borderRadius,
        iconWidth: iconComputed?.width,
        iconHeight: iconComputed?.height,
      }
      const badge = button.querySelector('[data-filter-count]') as HTMLElement | null
      if (badge) {
        const badgeComputed = window.getComputedStyle(badge)
        badgeStyles = {
          fontSize: badgeComputed.fontSize,
          lineHeight: badgeComputed.lineHeight,
          paddingInline: (badgeComputed as any).paddingInline,
          paddingLeft: badgeComputed.paddingLeft,
          paddingRight: badgeComputed.paddingRight,
          minWidth: badgeComputed.minWidth,
          height: badgeComputed.height,
          borderRadius: badgeComputed.borderRadius,
        }
      }
      const naturalWidth = button.offsetWidth || anchor.width
      const naturalHeight = button.offsetHeight || anchor.height
      const safeWidth = naturalWidth || anchor.width || 1
      const safeHeight = naturalHeight || anchor.height || 1
      const scaleX = safeWidth ? anchor.width / safeWidth : 1
      const scaleY = safeHeight ? anchor.height / safeHeight : 1
      buttonBox = {
        width: safeWidth,
        height: safeHeight,
      }
      buttonScale = {
        x: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
        y: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
      }
    }
    if (!buttonBox) {
      buttonBox = { width: anchor.width || 1, height: anchor.height || 1 }
    }
    if (!buttonScale) {
      buttonScale = { x: 1, y: 1 }
    }
    setArrivalFilterPopoverMetrics({
      popoverLeft: anchor.left + anchor.width / 2,
      popoverTop: anchor.bottom + 12,
      anchorRect: {
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        height: anchor.height,
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      buttonStyles,
      badgeStyles,
      buttonBox,
      buttonScale,
    })
  }, [])

  const updateTransferFilterPopoverCoords = useCallback(() => {
    if (typeof window === 'undefined') return
    const anchorEl = transferFiltersRef.current
    if (!anchorEl) return
    const anchor = anchorEl.getBoundingClientRect()
    const button = anchorEl.querySelector('button') as HTMLButtonElement | null
    let buttonStyles: FilterButtonSnapshot['buttonStyles'] = null
    let badgeStyles: FilterButtonSnapshot['badgeStyles'] = null
    let buttonBox: FilterButtonSnapshot['buttonBox'] | null = null
    let buttonScale: FilterButtonSnapshot['buttonScale'] | null = null
    if (button) {
      const computed = window.getComputedStyle(button)
      const icon = button.querySelector('svg') as SVGElement | null
      const iconComputed = icon ? window.getComputedStyle(icon) : null
      buttonStyles = {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        gap: (computed as any).columnGap || computed.gap,
        paddingTop: computed.paddingTop,
        paddingBottom: computed.paddingBottom,
        paddingLeft: computed.paddingLeft,
        paddingRight: computed.paddingRight,
        borderRadius: computed.borderRadius,
        iconWidth: iconComputed?.width,
        iconHeight: iconComputed?.height,
      }
      const badge = button.querySelector('[data-filter-count]') as HTMLElement | null
      if (badge) {
        const badgeComputed = window.getComputedStyle(badge)
        badgeStyles = {
          fontSize: badgeComputed.fontSize,
          lineHeight: badgeComputed.lineHeight,
          paddingInline: (badgeComputed as any).paddingInline,
          paddingLeft: badgeComputed.paddingLeft,
          paddingRight: badgeComputed.paddingRight,
          minWidth: badgeComputed.minWidth,
          height: badgeComputed.height,
          borderRadius: badgeComputed.borderRadius,
        }
      }
      const naturalWidth = button.offsetWidth || anchor.width
      const naturalHeight = button.offsetHeight || anchor.height
      const safeWidth = naturalWidth || anchor.width || 1
      const safeHeight = naturalHeight || anchor.height || 1
      const scaleX = safeWidth ? anchor.width / safeWidth : 1
      const scaleY = safeHeight ? anchor.height / safeHeight : 1
      buttonBox = {
        width: safeWidth,
        height: safeHeight,
      }
      buttonScale = {
        x: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : 1,
        y: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : 1,
      }
    }
    if (!buttonBox) {
      buttonBox = { width: anchor.width || 1, height: anchor.height || 1 }
    }
    if (!buttonScale) {
      buttonScale = { x: 1, y: 1 }
    }
    setTransferFilterPopoverMetrics({
      popoverLeft: anchor.left + anchor.width / 2,
      popoverTop: anchor.bottom + 12,
      anchorRect: {
        left: anchor.left,
        top: anchor.top,
        width: anchor.width,
        height: anchor.height,
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      buttonStyles,
      badgeStyles,
      buttonBox,
      buttonScale,
    })
  }, [])

  const toggleArrivalStage = useCallback((value: ArrivalStage) => {
    setArrivalFilters((prev) => {
      const exists = prev.stages.includes(value)
      const nextStages = exists
        ? prev.stages.filter((stage) => stage !== value)
        : [...prev.stages, value]
      return { ...prev, stages: nextStages }
    })
  }, [])

  const toggleArrivalType = useCallback((value: ArrivalType) => {
    setArrivalFilters((prev) => {
      const exists = prev.types.includes(value)
      const nextTypes = exists
        ? prev.types.filter((type) => type !== value)
        : [...prev.types, value]
      return { ...prev, types: nextTypes }
    })
  }, [])

  const toggleArrivalSupplier = useCallback((value: string) => {
    setArrivalFilters((prev) => {
      const exists = prev.suppliers.includes(value)
      const nextSuppliers = exists
        ? prev.suppliers.filter((supplier) => supplier !== value)
        : [...prev.suppliers, value]
      return { ...prev, suppliers: nextSuppliers }
    })
  }, [])

  const updateArrivalDate = useCallback((key: 'startDate' | 'endDate', value: string) => {
    setArrivalFilters((prev) => {
      const nextValue = value?.trim() ? value : null
      return { ...prev, [key]: nextValue }
    })
  }, [])

  const clearArrivalFilters = useCallback(() => {
    setArrivalFilters({ ...DEFAULT_ARRIVAL_FILTERS })
  }, [])

  const toggleTransferStatus = useCallback((value: TransferStatus) => {
    setTransferFilters((prev) => {
      const exists = prev.statuses.includes(value)
      const nextStatuses = exists
        ? prev.statuses.filter((status) => status !== value)
        : [...prev.statuses, value]
      return { ...prev, statuses: nextStatuses }
    })
  }, [])

  const toggleTransferDepot = useCallback(
    (key: 'fromDepots' | 'toDepots', value: string) => {
      setTransferFilters((prev) => {
        const prevList = prev[key]
        const exists = prevList.includes(value)
        const nextList = exists ? prevList.filter((item) => item !== value) : [...prevList, value]
        return { ...prev, [key]: nextList }
      })
    },
    []
  )

  const updateTransferDate = useCallback((key: 'startDate' | 'endDate', value: string) => {
    setTransferFilters((prev) => {
      const nextValue = value?.trim() ? value : null
      return { ...prev, [key]: nextValue }
    })
  }, [])

  const clearTransferFilters = useCallback(() => {
    setTransferFilters({ ...DEFAULT_TRANSFER_FILTERS })
  }, [])

  useEffect(() => {
    if (!arrivalFiltersOpen) return
    function onDocClick(ev: MouseEvent) {
      const target = ev.target as Node
      if (arrivalFiltersRef.current?.contains(target)) return
      if (arrivalFilterPopoverRef.current?.contains(target)) return
      setArrivalFiltersOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setArrivalFiltersOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [arrivalFiltersOpen])

  useEffect(() => {
    if (!arrivalFiltersOpen) {
      setArrivalFilterPopoverMetrics(null)
      return
    }
    updateArrivalFilterPopoverCoords()
    const handle = () => updateArrivalFilterPopoverCoords()
    window.addEventListener('resize', handle)
    window.addEventListener('scroll', handle, true)
    return () => {
      window.removeEventListener('resize', handle)
      window.removeEventListener('scroll', handle, true)
    }
  }, [arrivalFiltersOpen, updateArrivalFilterPopoverCoords])

  useEffect(() => {
    if (topTab !== 'arrivals') {
      setArrivalFiltersOpen(false)
      setArrivalFilterPopoverMetrics(null)
      setArrivalQuickFilter('all')
    }
  }, [topTab])

  useEffect(() => {
    if (!transferFiltersOpen) return
    function onDocClick(ev: MouseEvent) {
      const target = ev.target as Node
      if (transferFiltersRef.current?.contains(target)) return
      if (transferFilterPopoverRef.current?.contains(target)) return
      setTransferFiltersOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setTransferFiltersOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [transferFiltersOpen])

  useEffect(() => {
    if (!transferFiltersOpen) {
      setTransferFilterPopoverMetrics(null)
      return
    }
    updateTransferFilterPopoverCoords()
    const handle = () => updateTransferFilterPopoverCoords()
    window.addEventListener('resize', handle)
    window.addEventListener('scroll', handle, true)
    return () => {
      window.removeEventListener('resize', handle)
      window.removeEventListener('scroll', handle, true)
    }
  }, [transferFiltersOpen, updateTransferFilterPopoverCoords])

  useEffect(() => {
    if (topTab !== 'transfers') {
      setTransferFiltersOpen(false)
      setTransferFilterPopoverMetrics(null)
      setTransferQuickFilter('all')
    }
  }, [topTab])

  const transferSummary = useMemo(() => {
    const productCostMap = new Map<string, number>()
    items.forEach((product) => {
      if (typeof product.cost === 'number' && Number.isFinite(product.cost)) {
        productCostMap.set(product.id, product.cost)
      }
    })
    const summary = {
      pending: 0,
      inTransit: 0,
      completed: 0,
      cancelled: 0,
      quantity: 0,
      value: 0,
    }
    transfersForDepot.forEach((record) => {
      summary[record.status] += 1
      summary.quantity += Number.isFinite(record.quantity) ? record.quantity : 0
      const productCost = productCostMap.get(record.productId) ?? 0
      summary.value += productCost * (Number.isFinite(record.quantity) ? record.quantity : 0)
    })
    return summary
  }, [transfersForDepot, items])

  const transferStockLookup = useMemo(() => {
    const lookup: Record<string, Record<string, number>> = {}
    Object.entries(stocks).forEach(([productId, depotMap]) => {
      if (!depotMap) return
      const depotQuantities: Record<string, number> = {}
      depots.forEach((depot) => {
        const depotId = depot.id as DepotId
        const quantity = depotMap[depotId]?.quantity ?? 0
        depotQuantities[depotId] = Math.max(0, Math.round(quantity))
      })
      lookup[productId] = depotQuantities
    })
    return lookup
  }, [stocks, depots])

  const [transferQuickFilter, setTransferQuickFilter] = useState<TransferStatus | 'all'>('all')

  const transferCards = useMemo(
    () => [
      {
        id: 'pending',
        label: 'En attente',
        icon: 'schedule',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(transferSummary.pending, 0),
        filter: 'pending' as const,
      },
      {
        id: 'inTransit',
        label: 'En cours',
        icon: 'local_shipping',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(transferSummary.inTransit, 0),
        filter: 'inTransit' as const,
      },
      {
        id: 'completed',
        label: 'Complétés',
        icon: 'check_circle',
        iconClass: 'text-emerald-600',
        valueClass: 'text-emerald-600',
        value: formatFr(transferSummary.completed, 0),
        filter: 'completed' as const,
      },
      {
        id: 'cancelled',
        label: 'Annulés',
        icon: 'cancel',
        iconClass: 'text-red-600',
        valueClass: 'text-red-600',
        value: formatFr(transferSummary.cancelled, 0),
        filter: 'cancelled' as const,
      },
      {
        id: 'quantity',
        label: 'Qté transférée',
        icon: 'swap_horiz',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: formatFr(transferSummary.quantity, 0),
        filter: 'all' as const,
      },
      {
        id: 'value',
        label: 'Valeur transférée',
        icon: 'paid',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-500',
        value: `${formatFr(transferSummary.value, 2)} DH`,
        filter: 'all' as const,
      },
    ],
    [transferSummary]
  )

  const filteredArrivals = useMemo(() => {
    if (!arrivalsForDepot.length) return [] as ArrivalRecord[]
    const q = query.trim().toLowerCase()
    return arrivalsForDepot.filter((record) => {
      if (!arrivalMatchesDateRange(record.createdAt, arrivalFilters.startDate, arrivalFilters.endDate)) {
        return false
      }
      if (arrivalQuickFilter !== 'all') {
        if (arrivalQuickFilter === 'returns') {
          if (record.type !== 'return') return false
        } else if (record.stage !== arrivalQuickFilter) {
          return false
        }
      }
      if (arrivalFilters.stages.length && !arrivalFilters.stages.includes(record.stage)) return false
      if (arrivalFilters.types.length && !arrivalFilters.types.includes(record.type)) return false
      if (arrivalFilters.suppliers.length) {
        const supplierId = supplierFilterId(resolveArrivalSupplierLabel(record))
        if (!arrivalFilters.suppliers.includes(supplierId)) return false
      }
      if (!q) return true
      const tokens = [
        record.productName,
        record.productCategory ?? '',
        record.supplierName,
        record.supplierCompany ?? '',
        resolveArrivalSupplierLabel(record),
        record.orderReference,
        ARRIVAL_STAGE_LABELS[record.stage] ?? record.stage,
        ARRIVAL_TYPE_LABELS[record.type] ?? record.type,
        formatArrivalDateLabel(record.createdAt),
      ]
      return tokens.some((token) => token && token.toLowerCase().includes(q))
    })
  }, [arrivalsForDepot, query, arrivalFilters, arrivalQuickFilter])

  const arrivalRows = useMemo(() => {
    if (!filteredArrivals.length) return [] as ArrivalRecord[]
    return [...filteredArrivals].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [filteredArrivals])

  const filteredTransfers = useMemo(() => {
    if (!transfersForDepot.length) return [] as TransferRecord[]
    const q = query.trim().toLowerCase()
    return transfersForDepot.filter((record) => {
      if (!arrivalMatchesDateRange(record.createdAt, transferFilters.startDate, transferFilters.endDate)) {
        return false
      }
      if (transferQuickFilter !== 'all' && record.status !== transferQuickFilter) return false
      if (transferFilters.statuses.length && !transferFilters.statuses.includes(record.status)) return false
      if (transferFilters.fromDepots.length && !transferFilters.fromDepots.includes(record.fromDepot)) return false
      if (transferFilters.toDepots.length && !transferFilters.toDepots.includes(record.toDepot)) return false
      if (!q) return true
      const tokens = [
        record.productName,
        record.productCategory ?? '',
        depotLabelMap.get(record.fromDepot) ?? record.fromDepot,
        depotLabelMap.get(record.toDepot) ?? record.toDepot,
        TRANSFER_STATUS_LABELS[record.status] ?? record.status,
        formatArrivalDateLabel(record.createdAt),
      ]
      return tokens.some((token) => token && token.toLowerCase().includes(q))
    })
  }, [transfersForDepot, query, transferFilters, depotLabelMap, transferQuickFilter])

  const transferRows = useMemo(() => {
    if (!filteredTransfers.length) return [] as TransferRecord[]
    return [...filteredTransfers].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [filteredTransfers])

  const { rows: movementRows, summary: movementSummary } = useMemo(() => {
    if (!arrivals.length && !transfers.length && !sales.length) {
      return {
        rows: [] as MovementRow[],
        summary: {
          inQuantity: 0,
          outQuantity: 0,
          netQuantity: 0,
          arrivalCount: 0,
          returnCount: 0,
          transferCount: 0,
          saleCount: 0,
        } as MovementSummary,
      }
    }

    const rows: MovementRow[] = []
    const productMap = new Map(items.map((item) => [item.id, item]))
    const includeDepot = (depotId: string) => tab === 'global' || depotId === tab
    const normalizeDepotId = (value: string | undefined | null) => {
      const trimmed = (value ?? '').trim()
      return trimmed || 'global'
    }
    const enhanceProductMeta = (row: MovementRow): MovementRow => {
      if (!row.productId) return row
      const product = productMap.get(row.productId)
      if (!product) return row
      const nextName = product.name || row.productName
      const nextCategory = product.category ?? row.productCategory
      if (nextName === row.productName && nextCategory === row.productCategory) {
        return row
      }
      return {
        ...row,
        productName: nextName,
        productCategory: nextCategory,
      }
    }

    let inQuantity = 0
    let outQuantity = 0
    const arrivalIds = new Set<string>()
    const returnIds = new Set<string>()
    const transferIds = new Set<string>()
    const saleIds = new Set<string>()

    const pushRow = (candidate: MovementRow) => {
      const row = enhanceProductMeta(candidate)
      rows.push(row)
      const meta = MOVEMENT_KIND_META[row.kind]
      if (meta.direction === 'in') {
        inQuantity += row.quantity
      } else {
        outQuantity += row.quantity
      }
      switch (row.kind) {
        case 'arrival':
          arrivalIds.add(row.sourceId)
          break
        case 'arrivalReturn':
          returnIds.add(row.sourceId)
          break
        case 'transferIn':
        case 'transferOut':
          transferIds.add(row.sourceId)
          break
        case 'sale':
          saleIds.add(row.sourceId)
          break
        default:
          break
      }
    }

    arrivals.forEach((arrival) => {
      const baseKind: MovementKind = arrival.type === 'return' ? 'arrivalReturn' : 'arrival'
      const entries = Object.entries(arrival.depotQuantities ?? {})
      let assignedTotal = 0
      if (entries.length) {
        entries.forEach(([depotIdRaw, qtyRaw]) => {
          const depotId = normalizeDepotId(depotIdRaw)
          const quantity = toPositiveInteger(qtyRaw)
          if (quantity <= 0) return
          assignedTotal += quantity
          if (!includeDepot(depotId)) return
          pushRow({
            id: `arrival-${arrival.id}-${depotId}`,
            sourceId: arrival.id,
            createdAt: arrival.createdAt,
            kind: baseKind,
            productId: arrival.productId,
            productName: arrival.productName,
            productCategory: arrival.productCategory,
            quantity,
            depotId,
          })
        })
      }
      const fallbackQuantity = toPositiveInteger(arrival.totalQuantity)
      const remainder = Math.max(0, fallbackQuantity - assignedTotal)

      if (!entries.length && fallbackQuantity > 0) {
        const depotId = 'global'
        if (includeDepot(depotId)) {
          pushRow({
            id: `arrival-${arrival.id}-global`,
            sourceId: arrival.id,
            createdAt: arrival.createdAt,
            kind: baseKind,
            productId: arrival.productId,
            productName: arrival.productName,
            productCategory: arrival.productCategory,
            quantity: fallbackQuantity,
            depotId,
          })
        }
      } else if (remainder > 0) {
        const depotId = 'global'
        if (includeDepot(depotId)) {
          pushRow({
            id: `arrival-${arrival.id}-global`,
            sourceId: arrival.id,
            createdAt: arrival.createdAt,
            kind: baseKind,
            productId: arrival.productId,
            productName: arrival.productName,
            productCategory: arrival.productCategory,
            quantity: remainder,
            depotId,
          })
        }
      }
    })

    transfers.forEach((transfer) => {
      if (transfer.status !== 'completed') return
      const transferQuantity = toPositiveInteger(transfer.quantity)
      if (transferQuantity <= 0) return
      const fromDepot = normalizeDepotId(transfer.fromDepot)
      const toDepot = normalizeDepotId(transfer.toDepot)
      if (includeDepot(fromDepot)) {
        pushRow({
          id: `transfer-${transfer.id}-out`,
          sourceId: transfer.id,
          createdAt: transfer.createdAt,
          kind: 'transferOut',
          productId: transfer.productId,
          productName: transfer.productName,
          productCategory: transfer.productCategory,
          quantity: transferQuantity,
          depotId: fromDepot,
          fromDepot,
          toDepot,
        })
      }
      if (includeDepot(toDepot)) {
        pushRow({
          id: `transfer-${transfer.id}-in`,
          sourceId: transfer.id,
          createdAt: transfer.createdAt,
          kind: 'transferIn',
          productId: transfer.productId,
          productName: transfer.productName,
          productCategory: transfer.productCategory,
          quantity: transferQuantity,
          depotId: toDepot,
          fromDepot,
          toDepot,
        })
      }
    })

    sales.forEach((sale) => {
      if (sale.quantity <= 0) return
      const depotId = normalizeDepotId(sale.depotId)
      if (!includeDepot(depotId)) return
      pushRow({
        id: `sale-${sale.id}`,
        sourceId: sale.saleId,
        createdAt: sale.createdAt,
        kind: 'sale',
        productId: sale.productId,
        productName: sale.productName,
        productCategory: sale.productCategory,
        quantity: sale.quantity,
        depotId,
      })
    })

    const sorted = rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    const q = query.trim().toLowerCase()
    const filteredByQuery = q
      ? sorted.filter((row) => {
          const depotLabel = depotLabelMap.get(row.depotId) ?? (row.depotId === 'global' ? 'Global' : row.depotId)
          const fromLabel = row.fromDepot ? depotLabelMap.get(row.fromDepot) ?? row.fromDepot : ''
          const toLabel = row.toDepot ? depotLabelMap.get(row.toDepot) ?? row.toDepot : ''
          const meta = MOVEMENT_KIND_META[row.kind]
          const tokens = [
            row.productName,
            row.productCategory ?? '',
            depotLabel,
            fromLabel,
            toLabel,
            meta?.label ?? '',
            formatArrivalDateLabel(row.createdAt),
          ]
          return tokens.some((token) => token && token.toLowerCase().includes(q))
        })
      : sorted

    const matchesFilter = (row: MovementRow) => {
      switch (movementFilter) {
        case 'incoming':
          return MOVEMENT_KIND_META[row.kind]?.direction === 'in'
        case 'outgoing':
          return MOVEMENT_KIND_META[row.kind]?.direction === 'out'
        case 'arrivals':
          return row.kind === 'arrival'
        case 'transfers':
          return row.kind === 'transferIn' || row.kind === 'transferOut'
        case 'sales':
          return row.kind === 'sale'
        case 'all':
        default:
          return true
      }
    }

    const filtered = filteredByQuery.filter(matchesFilter)

    const summary: MovementSummary = {
      inQuantity,
      outQuantity,
      netQuantity: inQuantity - outQuantity,
      arrivalCount: arrivalIds.size,
      returnCount: returnIds.size,
      transferCount: transferIds.size,
      saleCount: saleIds.size,
    }

    return { rows: filtered, summary }
  }, [arrivals, transfers, sales, tab, query, depotLabelMap, items, movementFilter])

  const movementCards = useMemo(() => {
    const formattedIn = movementSummary.inQuantity > 0 ? `+${formatFr(movementSummary.inQuantity, 0)}` : '0'
    const formattedOut = movementSummary.outQuantity > 0 ? `-${formatFr(movementSummary.outQuantity, 0)}` : '0'
    const net = movementSummary.netQuantity
    const netLabel =
      net === 0 ? '0' : `${net > 0 ? '+' : '-'}${formatFr(Math.abs(net), 0)}`
    const netClass =
      net > 0 ? 'text-emerald-600' : net < 0 ? 'text-rose-500' : 'text-slate-500'
    return [
      {
        id: 'net',
        label: 'Total',
        icon: 'stacked_bar_chart',
        iconClass: netClass,
        valueClass: netClass,
        value: netLabel,
        filter: 'all' as const,
      },
      {
        id: 'incoming',
        label: 'Entrées',
        icon: 'call_received',
        iconClass: 'text-emerald-600',
        valueClass: 'text-emerald-600',
        value: formattedIn,
        filter: 'incoming' as const,
      },
      {
        id: 'outgoing',
        label: 'Sorties',
        icon: 'call_made',
        iconClass: 'text-rose-500',
        valueClass: 'text-rose-500',
        value: formattedOut,
        filter: 'outgoing' as const,
      },
      {
        id: 'arrivals',
        label: 'Arrivages',
        icon: 'inventory_2',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-600',
        value: formatFr(movementSummary.arrivalCount, 0),
        filter: 'arrivals' as const,
      },
      {
        id: 'transfers',
        label: 'Transferts',
        icon: 'swap_horiz',
        iconClass: 'text-sky-500',
        valueClass: 'text-sky-600',
        value: formatFr(movementSummary.transferCount, 0),
        filter: 'transfers' as const,
      },
      {
        id: 'sales',
        label: 'Ventes',
        icon: 'shopping_cart',
        iconClass: 'text-slate-500',
        valueClass: 'text-slate-600',
        value: formatFr(movementSummary.saleCount, 0),
        filter: 'sales' as const,
      },
    ]
  }, [movementSummary])

  useEffect(() => {
    if (topTab !== 'arrivals' && showArrivalForm) {
      setShowArrivalForm(false)
    }
  }, [topTab, showArrivalForm])

  useEffect(() => {
    if (topTab !== 'transfers' && showTransferForm) {
      setShowTransferForm(false)
      setEditingTransfer(null)
    }
  }, [topTab, showTransferForm])

  // Derived KPI metrics for the active depot
  const kpis = useMemo(() => {
    let alertsCount = 0
    let outOfStockCount = 0
    let totalCost = 0
    let totalValue = 0

    for (const p of items) {
      if (tab === 'global') {
        // Dépôt Global : agréger tous les dépôts
        const allDepots = depots.filter(d => d.id !== 'global')
        let productQty = 0
        let productCost = 0
        let productValue = 0
        let productAlert = 0
        let hasAnyAlert = false

        allDepots.forEach(depot => {
          const depotStock = stocks[p.id]?.[depot.id as DepotId]
          const depotQty = depotStock?.quantity ?? 0
          productQty += depotQty

          const fallbackPrice = typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : 0
          const effectiveSalePrice =
            typeof depotStock?.sale_price === 'number' && Number.isFinite(depotStock.sale_price)
              ? depotStock.sale_price
              : fallbackPrice

          if (depotStock) {
            productCost += depotStock.total_cost ?? (depotQty * (depotStock.unit_cost ?? 0))
            productValue += depotQty * effectiveSalePrice
          } else if (depotQty > 0) {
            productValue += depotQty * fallbackPrice
          }

          // Vérifier les alertes dans inventory_stock ou dans product.alerts
          const stockAlert = depotStock?.stock_alert
          const productAlertForDepot = (p.alerts || {})[depot.id as string]
          const alert = stockAlert ?? productAlertForDepot

          if (typeof alert === 'number') {
            productAlert += alert
            hasAnyAlert = true
          }
        })

        if (hasAnyAlert && productQty < productAlert) alertsCount++
        if (productQty === 0 && Object.keys(stocks[p.id] || {}).length > 0) outOfStockCount++
        totalCost += productCost
        totalValue += productValue
      } else {
        // Dépôt spécifique
        const stockData = stocks[p.id]?.[tab as DepotId]
        const hasStock = stockData !== undefined
        const qty = stockData?.quantity ?? 0
        const cost = stockData?.unit_cost ?? 0
        const price = stockData?.sale_price ?? (typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : 0)

        // Check alerts from stock_alert or product alerts
        const stockAlert = stockData?.stock_alert
        const productAlert = (p.alerts || {})[tab as string]
        const alert = stockAlert ?? productAlert

        if (typeof alert === 'number' && qty < alert) alertsCount++
        if (hasStock && qty === 0) outOfStockCount++

        if (qty > 0) {
          totalCost += stockData?.total_cost ?? (qty * cost)
          totalValue += qty * price
        }
      }
    }

    const theoreticalProfit = totalValue - totalCost
    const theoreticalRevenue = totalValue
    const theoreticalMarginPct = theoreticalRevenue > 0 ? (theoreticalProfit / theoreticalRevenue) * 100 : 0
    return { alertsCount, outOfStockCount, totalCost, totalValue, theoreticalProfit, theoreticalRevenue, theoreticalMarginPct }
  }, [items, stocks, tab, depots])

  useEffect(() => { if (open) setMinimized(false) }, [open])
  useEffect(() => {
    if (open) {
      if (minimized) setRestoreKey((k) => k + 1)
      setMinimized(false)
    }
  }, [openSignal])

  // (Sidebar now uses a compact fixed width)

  const handleArrivalSave = useCallback((payload: ArrivalFormResult) => {
    const product = items.find((p) => p.id === payload.productId)
    const sanitizedTotalQty = Math.max(0, Math.round(payload.totalQuantity))
    const sanitizedDepotQuantities = sanitizeDepotQuantities(payload.depotQuantities)
    const safeCostUnits = payload.costUnits && payload.costUnits > 0 ? payload.costUnits : sanitizedTotalQty
    const normalizedPayload: ArrivalFormResult = {
      ...payload,
      totalQuantity: sanitizedTotalQty,
      depotQuantities: sanitizedDepotQuantities,
    }

    const coerceUuid = (value?: string) => {
      const trimmed = (value ?? '').trim()
      if (!trimmed) return null
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      return uuidRegex.test(trimmed) ? trimmed : null
    }

    const coerceDate = (value?: string) => {
      const trimmed = (value ?? '').trim()
      return trimmed ? trimmed : null
    }

    const coerceNumber = (value?: number) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

    const dbPayload: Record<string, unknown> = {
      arrival_type: payload.type,
      arrival_stage: payload.stage,
      product_id: coerceUuid(payload.productId),
      supplier_id: coerceUuid(payload.supplierId),
      supplier_name: payload.supplierName || null,
      order_reference: payload.orderReference || null,
      depot_quantities: sanitizedDepotQuantities,
      total_quantity: sanitizedTotalQty,
      unit_cost: Number.isFinite(payload.unitCost) ? payload.unitCost : 0,
      total_cost: Number.isFinite(payload.unitCost) ? payload.unitCost * sanitizedTotalQty : 0,
      cost_supplier_price: coerceNumber(payload.costSupplierPrice) ?? 0,
      cost_insurance: coerceNumber(payload.costInsurance) ?? 0,
      cost_import_vat: coerceNumber(payload.costImportVat) ?? 0,
      cost_lab_fees: coerceNumber(payload.costLabFees) ?? 0,
      cost_internal_transport: coerceNumber(payload.costInternalTransport) ?? 0,
      cost_documentation: coerceNumber(payload.costDocumentation) ?? 0,
      cost_bank_fees: coerceNumber(payload.costBankFees) ?? 0,
      cost_customs_duties: coerceNumber(payload.costCustomsDuties) ?? 0,
      cost_forwarding_fees: coerceNumber(payload.costForwardingFees) ?? 0,
      cost_maritime_transport: coerceNumber(payload.costMaritimeTransport) ?? 0,
      cost_packaging: coerceNumber(payload.costPackaging) ?? 0,
      cost_units: Math.max(0, Math.round(safeCostUnits)),
      expected_date: coerceDate(payload.expectedDate),
      refund_amount: coerceNumber(payload.refundAmount),
      origin: payload.origin || null,
      reason: payload.reason || null,
      product_name: product?.name || payload.productId || null,
    }

    const buildRecord = (createdAt: string, id?: string): ArrivalRecord => ({
      id: id ?? normalizedPayload.id ?? `arr-${Date.now()}`,
      createdAt,
      type: normalizedPayload.type,
      stage: normalizedPayload.stage,
      productId: normalizedPayload.productId,
      productName: product?.name ?? (normalizedPayload.productId || 'Arrivage'),
      productCategory: product?.category,
      supplierId: normalizedPayload.supplierId,
      supplierName: normalizedPayload.supplierName || '—',
      supplierCompany: (() => {
        const derived = supplierCompanyLabel(normalizedPayload.supplierName)
        return derived === '—' ? undefined : derived
      })(),
      orderReference: normalizedPayload.orderReference,
      depotQuantities: normalizedPayload.depotQuantities,
      totalQuantity: normalizedPayload.totalQuantity,
      unitCost: Number.isFinite(normalizedPayload.unitCost) ? normalizedPayload.unitCost : 0,
      totalCost: Number.isFinite(normalizedPayload.unitCost) ? normalizedPayload.unitCost * sanitizedTotalQty : 0,
      expectedDate: normalizedPayload.expectedDate || undefined,
      refundAmount: normalizedPayload.refundAmount ?? undefined,
      origin: normalizedPayload.origin || undefined,
      reason: normalizedPayload.reason || undefined,
      costSupplierPrice: normalizedPayload.costSupplierPrice ?? 0,
      costInsurance: normalizedPayload.costInsurance ?? 0,
      costImportVat: normalizedPayload.costImportVat ?? 0,
      costLabFees: normalizedPayload.costLabFees ?? 0,
      costInternalTransport: normalizedPayload.costInternalTransport ?? 0,
      costDocumentation: normalizedPayload.costDocumentation ?? 0,
      costBankFees: normalizedPayload.costBankFees ?? 0,
      costCustomsDuties: normalizedPayload.costCustomsDuties ?? 0,
      costForwardingFees: normalizedPayload.costForwardingFees ?? 0,
      costMaritimeTransport: normalizedPayload.costMaritimeTransport ?? 0,
      costPackaging: normalizedPayload.costPackaging ?? 0,
      costUnits: Math.max(0, Math.round(safeCostUnits)),
    })

    void (async () => {
      try {
        const recordId = payload.id
        let overrides: Record<string, unknown> = {}

        console.log('[Inventory] Début handleArrivalSave', { recordId, payload })

        while (true) {
          const rowPayload = buildArrivalDbPayload({ ...dbPayload, ...overrides })
          console.log('[Inventory] Tentative d\'insertion/mise à jour', { recordId, rowPayload })

          let response
          if (recordId) {
            response = await supabase.from('inventory_arrivals').update(rowPayload).eq('id', recordId)
          } else {
            response = await supabase.from('inventory_arrivals').insert([rowPayload])
          }

          console.log('[Inventory] Réponse Supabase', { error: response.error, data: response.data })

          if (!response.error) {
            console.log('[Inventory] Insertion/mise à jour réussie')
            break
          }

          const error = response.error
          if (error.code === '23503') {
            const message = [error.message ?? '', error.details ?? ''].join(' ')
            const fallback: Record<string, unknown> = {}
            if (message.includes('product_id') || message.includes('"products"')) {
              fallback.product_id = null
            }
            if (message.includes('supplier_id') || message.includes('"contacts"')) {
              fallback.supplier_id = null
            }
            if (Object.keys(fallback).length) {
              console.warn('[Inventory] Arrival sync retrying without missing references', error)
              overrides = { ...overrides, ...fallback }
              continue
            }
          }

          const missingColumn = extractMissingArrivalColumn(error)
          if (missingColumn && markUnsupportedArrivalColumn(missingColumn)) {
            continue
          }

          throw error
        }

        await persistArrivalStockDelta(normalizedPayload)
        await fetchArrivalsFromSupabase()
        // Rafraîchir le stock après l'enregistrement de l'arrivage
        await fetchStockFromSupabase()
      } catch (error) {
        console.error('[Inventory] Failed to sync arrival with Supabase', error)
        await persistArrivalStockDelta(normalizedPayload)
        await fetchStockFromSupabase()
        setArrivals((prev) => {
          if (normalizedPayload.id) {
            const updated = prev.map((record) => {
              if (record.id !== normalizedPayload.id) return record
              return buildRecord(record.createdAt, normalizedPayload.id ?? record.id)
            })
            return updated.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          }
          const createdAt = new Date().toISOString()
          const record = buildRecord(createdAt)
          const next = [record, ...prev]
          return next
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, MAX_ARRIVAL_HISTORY)
        })
      } finally {
        setEditingArrival(null)
      }
    })()
  }, [items, fetchArrivalsFromSupabase, fetchStockFromSupabase, buildArrivalDbPayload, markUnsupportedArrivalColumn, persistArrivalStockDelta])

  const handleTransferSave = useCallback(async (payload: TransferFormPayload) => {
    const product = items.find((p) => p.id === payload.productId)
    const normalizedNotes = payload.notes?.trim() ? payload.notes.trim() : undefined
    const baseRecord: TransferRecord = {
      id: payload.id ?? '',
      createdAt: payload.createdAt,
      status: payload.status,
      productId: payload.productId,
      productName: product?.name ?? 'Produit transféré',
      productCategory: product?.category,
      fromDepot: payload.fromDepot,
      toDepot: payload.toDepot,
      quantity: payload.quantity,
      notes: normalizedNotes,
    }

    const previousRecord = payload.id ? transfers.find((record) => record.id === payload.id) : undefined
    let finalRecord: TransferRecord | null = null

    if (payload.id) {
      const transferId = payload.id
      const recordForUpdate: TransferRecord = { ...baseRecord, id: transferId }
      try {
        const { data, error } = await supabase
          .from('inventory_transfers')
          .update({
            status: payload.status,
            product_id: payload.productId,
            product_name: baseRecord.productName,
            product_category: baseRecord.productCategory,
            from_depot: payload.fromDepot,
            to_depot: payload.toDepot,
            quantity: payload.quantity,
            notes: normalizedNotes ?? null,
          })
          .eq('id', payload.id)
          .select('*')
          .single()

          if (error) throw error

          if (data) {
            const mapped = mapSupabaseTransfer(data as SupabaseTransferRow, itemsRef.current)
            setTransfers((prev) => {
              const next = prev.map((record) => (record.id === mapped.id ? mapped : record))
              return next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            })
            finalRecord = mapped
          } else {
            setTransfers((prev) => {
              const next = prev.map((record) => (record.id === transferId ? recordForUpdate : record))
              return next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            })
            finalRecord = recordForUpdate
          }
          await fetchTransfersFromSupabase()
        } catch (error) {
          console.error('Transfer update failed', error)
          setTransfers((prev) => {
            const existing = prev.some((record) => record.id === transferId)
            const next = existing
              ? prev.map((record) => (record.id === transferId ? recordForUpdate : record))
              : [recordForUpdate, ...prev]
            return next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          })
          finalRecord = recordForUpdate
        }
        if (previousRecord?.status === 'completed') {
          adjustStocksForTransfer(previousRecord, 'revert')
        }
        if (finalRecord?.status === 'completed') {
          adjustStocksForTransfer(finalRecord, 'apply')
        }
        setEditingTransfer(null)
        setShowTransferForm(false)
        return
      }

    try {
      const { data, error } = await supabase
        .from('inventory_transfers')
        .insert({
          status: payload.status,
          product_id: payload.productId,
          product_name: baseRecord.productName,
          product_category: baseRecord.productCategory,
          from_depot: payload.fromDepot,
          to_depot: payload.toDepot,
          quantity: payload.quantity,
          notes: normalizedNotes ?? null,
          created_at: payload.createdAt,
        })
        .select('*')
        .single()

      if (error) throw error

      if (data) {
        const mapped = mapSupabaseTransfer(data as SupabaseTransferRow, itemsRef.current)
        setTransfers((prev) => {
          const next = [mapped, ...prev.filter((record) => record.id !== mapped.id)]
          return next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        })
        finalRecord = mapped
      }
      await fetchTransfersFromSupabase()
    } catch (error) {
      console.error('Transfer creation failed', error)
      const fallbackId = (() => {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID()
        }
        return `transfer-${Date.now()}`
      })()
      const fallbackRecord = { ...baseRecord, id: fallbackId }
      setTransfers((prev) => {
        const next = [fallbackRecord, ...prev]
        return next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      })
      finalRecord = fallbackRecord
    }

    if (finalRecord?.status === 'completed') {
      adjustStocksForTransfer(finalRecord, 'apply')
    }

    setEditingTransfer(null)
    setShowTransferForm(false)
  }, [items, transfers, fetchTransfersFromSupabase, adjustStocksForTransfer])

  const handleTransferEdit = useCallback((record: TransferRecord) => {
    setEditingTransfer(record)
    setShowTransferForm(true)
  }, [])

  const handleTransferDeleteRequest = useCallback((record: TransferRecord) => {
    setPendingTransferDeletion(record)
  }, [])

  const cancelTransferDelete = useCallback(() => {
    setPendingTransferDeletion(null)
  }, [])

  const confirmTransferDelete = useCallback(async () => {
    if (!pendingTransferDeletion) return
    const target = pendingTransferDeletion
    try {
      const { error } = await supabase.from('inventory_transfers').delete().eq('id', target.id)
      if (error) throw error
      await fetchTransfersFromSupabase()
    } catch (error) {
      console.error('Transfer deletion failed', error)
    } finally {
      setTransfers((prev) => prev.filter((record) => record.id !== target.id))
      if (target.status === 'completed') {
        adjustStocksForTransfer(target, 'revert')
      }
      setPendingTransferDeletion(null)
    }
  }, [pendingTransferDeletion, fetchTransfersFromSupabase, adjustStocksForTransfer])

  const handleArrivalDeleteRequest = useCallback((record: ArrivalRecord) => {
    setPendingDeletion(record)
  }, [])

  const revertArrivalStockForDeletion = useCallback(
    async (record: ArrivalRecord) => {
      if (record.stage !== 'validated') return
      const base = arrivalRecordToFormInitial(record)
      const normalized: ArrivalFormResult = {
        ...base,
        stage: 'draft',
        depotQuantities: {},
        totalQuantity: 0,
      }
      await persistArrivalStockDelta(normalized)
    },
    [persistArrivalStockDelta]
  )

  const confirmArrivalDelete = useCallback(() => {
    if (!pendingDeletion) return
    const target = pendingDeletion
    void (async () => {
      try {
        await revertArrivalStockForDeletion(target)
        const { error } = await supabase
          .from('inventory_arrivals')
          .delete()
          .eq('id', target.id)
        if (error) throw error
        await fetchArrivalsFromSupabase()
        // Rafraîchir le stock après la suppression de l'arrivage
        await fetchStockFromSupabase()
      } catch (error) {
        console.error('[Inventory] Failed to delete arrival from Supabase', error)
        setArrivals((prev) => prev.filter((record) => record.id !== target.id))
        await fetchStockFromSupabase()
      } finally {
        setPendingDeletion(null)
      }
    })()
  }, [pendingDeletion, fetchArrivalsFromSupabase, fetchStockFromSupabase, revertArrivalStockForDeletion])

  const cancelArrivalDelete = useCallback(() => {
    setPendingDeletion(null)
  }, [])

  const handleArrivalEdit = useCallback((record: ArrivalRecord) => {
    setEditingArrival(record)
    setShowArrivalForm(true)
  }, [])

  const arrivalFormInitialValue = useMemo(() => {
    if (!editingArrival) return undefined
    return arrivalRecordToFormInitial(editingArrival)
  }, [editingArrival])

  if (!open || minimized) return null

  return (
    <>
      <MacWindow
      title="Inventaire"
      dockId="inventory"
      restoreSignal={restoreKey}
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
      onLayoutChange={({ maximized }) => setIsFullscreen(maximized)}
      allowOverflow
    >
      <div className="relative flex h-full flex-col pl-6 pr-4 text-slate-800">
        {/* Toolbar with tabs (left) + action & search (right) */}
        <div className="flex items-center justify-between py-1.5 bg-transparent">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
              {topTabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTopTab(t.id)}
                  className={`${isFullscreen ? 'h-[24px] px-2.5 text-[11px]' : 'h-7 px-3 text-[12px]'} rounded-2xl transition-colors ${
                    topTab === t.id ? 'bg-white/70 text-slate-900 shadow' : 'text-slate-700 hover:bg-black/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {isFullscreen && (
              <nav className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
                {depots.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setTab(d.id)}
                    className={`inline-flex items-center gap-1.5 ${isFullscreen ? 'h-[24px] px-2.5 text-[11px]' : 'h-7 px-3 text-[12px]'} rounded-2xl transition-colors ${
                      tab === d.id ? 'bg-white/70 text-slate-900 shadow' : 'text-slate-600 hover:bg-black/10'
                    }`}
                    aria-current={tab === d.id}
                  >
                    <span
                      className="msr msr-thin"
                      style={{ fontSize: isFullscreen ? '11px' : 'calc(11px * 1.15)' }}
                    >
                      {d.icon}
                    </span>
                    <span className="truncate max-w-[120px]">{d.label}</span>
                  </button>
                ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-2">
            {topTab === 'arrivals' && (
              <>
                <div className="relative" ref={arrivalFiltersRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!arrivalFiltersOpen) updateArrivalFilterPopoverCoords()
                      setArrivalFiltersOpen((openState) => !openState)
                    }}
                    aria-haspopup="true"
                    aria-expanded={arrivalFiltersOpen}
                    className={arrivalFilterButtonClassName}
                  >
                    <svg
                      viewBox="0 0 20 20"
                      className="w-3.5 h-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 6h14M6 10h8M8 14h4" />
                    </svg>
                    <span>Filtrer</span>
                    {hasActiveArrivalFilters && (
                      <span
                        data-filter-count
                        className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                      >
                        {activeArrivalFiltersCount}
                      </span>
                    )}
                  </button>
                </div>
                {arrivalFiltersOpen && arrivalFilterPopoverMetrics &&
                  createPortal(
                    (() => {
                      const {
                        buttonScale,
                        buttonBox,
                        anchorRect,
                        buttonStyles,
                        badgeStyles,
                        popoverLeft,
                        popoverTop,
                      } = arrivalFilterPopoverMetrics
                      const hasScale =
                        Math.abs(buttonScale.x - 1) > 0.001 ||
                        Math.abs(buttonScale.y - 1) > 0.001
                      return (
                        <>
                          <div
                            className="fixed inset-0 z-[110] bg-slate-900/15 supports-[backdrop-filter]:bg-slate-900/10 backdrop-blur-[9px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
                            onClick={() => setArrivalFiltersOpen(false)}
                          />
                          <div
                            className="fixed z-[122]"
                            style={{
                              left: anchorRect.left,
                              top: anchorRect.top,
                              width: buttonBox.width,
                              height: buttonBox.height,
                              transform: hasScale
                                ? `scale(${buttonScale.x}, ${buttonScale.y})`
                                : undefined,
                              transformOrigin: hasScale ? 'top left' : undefined,
                            }}
                          >
                            <button
                              type="button"
                              className={`${arrivalFilterButtonClassName} w-full h-full justify-center`}
                              style={{
                                fontSize: buttonStyles?.fontSize,
                                lineHeight: buttonStyles?.lineHeight,
                                gap: buttonStyles?.gap,
                                paddingTop: buttonStyles?.paddingTop,
                                paddingBottom: buttonStyles?.paddingBottom,
                                paddingLeft: buttonStyles?.paddingLeft,
                                paddingRight: buttonStyles?.paddingRight,
                                borderRadius: buttonStyles?.borderRadius,
                              }}
                              onClick={() => setArrivalFiltersOpen(false)}
                            >
                              <svg
                                viewBox="0 0 20 20"
                                className="w-3.5 h-3.5"
                                style={{
                                  width: buttonStyles?.iconWidth,
                                  height: buttonStyles?.iconHeight,
                                }}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M3 6h14M6 10h8M8 14h4" />
                              </svg>
                              <span>Filtrer</span>
                              {hasActiveArrivalFilters && (
                                <span
                                  data-filter-count
                                  className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                                  style={{
                                    fontSize: badgeStyles?.fontSize,
                                    lineHeight: badgeStyles?.lineHeight,
                                    paddingInline: badgeStyles?.paddingInline,
                                    paddingLeft: badgeStyles?.paddingLeft,
                                    paddingRight: badgeStyles?.paddingRight,
                                    minWidth: badgeStyles?.minWidth,
                                    height: badgeStyles?.height,
                                    borderRadius: badgeStyles?.borderRadius,
                                  }}
                                >
                                  {activeArrivalFiltersCount}
                                </span>
                              )}
                            </button>
                          </div>
                          <div
                            ref={arrivalFilterPopoverRef}
                            className="pointer-events-auto fixed z-[120] w-[380px] origin-top transform -translate-x-1/2 scale-[0.94] rounded-3xl bg-white/75 p-5 text-slate-800 shadow-[0_32px_80px_-32px_rgba(15,23,42,0.55)] ring-1 ring-black/5 backdrop-blur-2xl flex flex-col items-stretch text-center gap-5"
                            style={{ left: popoverLeft, top: popoverTop }}
                          >
                            <div className="max-h-[368px] w-full space-y-5 overflow-y-auto pr-1.5">
                              <section className="space-y-3 text-left">
                                <header className="flex flex-col items-center gap-2">
                                  <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-600">
                                    Période
                                  </p>
                                </header>
                                <div className="space-y-5 rounded-[26px] border border-slate-200/70 bg-white/85 px-5 py-5 shadow-[0_28px_74px_-42px_rgba(15,23,42,0.5)]">
                                  <div className="grid gap-5 sm:grid-cols-2">
                                    {renderDateField('startDate', 'Début', arrivalFilters.startDate)}
                                    {renderDateField('endDate', 'Fin', arrivalFilters.endDate)}
                                  </div>
                                </div>
                              </section>
                              <section className="space-y-2.5">
                                <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Statut</p>
                                {arrivalStageOptions.length ? (
                                  <div className="flex flex-wrap justify-center gap-3 rounded-[28px] border border-slate-200/80 bg-white/75 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                    {arrivalStageOptions.map((option) => {
                                      const active = arrivalFilters.stages.includes(option.id)
                                      const icon = ARRIVAL_STAGE_ICONS[option.id] ?? 'info'
                                      const accent = ARRIVAL_STAGE_ACCENTS[option.id] ?? 'text-slate-500'
                                      return (
                                        <button
                                          type="button"
                                          key={option.id}
                                          onClick={() => toggleArrivalStage(option.id)}
                                          className={`${pillBaseClass} ${
                                            active
                                              ? 'border-blue-300/80 bg-gradient-to-br from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_10px_24px_-12px_rgba(59,130,246,0.55)]'
                                              : 'border-transparent bg-white/70 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                          }`}
                                        >
                                          <span className="inline-flex items-center gap-2">
                                            <span className={`msr msr-thin text-[14px] ${accent}`}>{icon}</span>
                                            <span className="truncate max-w-[140px]">{option.label}</span>
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-[12px] text-slate-400">Aucun statut disponible.</p>
                                )}
                              </section>
                              <section className="space-y-2.5">
                                <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Type d'arrivage</p>
                                {arrivalTypeOptions.length ? (
                                  <div className="flex flex-wrap justify-center gap-3 rounded-[28px] border border-slate-200/80 bg-white/75 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                    {arrivalTypeOptions.map((option) => {
                                      const active = arrivalFilters.types.includes(option.id)
                                      const accent = ARRIVAL_TYPE_ACCENTS[option.id] ?? 'text-slate-500'
                                      const icon = ARRIVAL_TYPE_ICONS[option.id] ?? 'inventory_2'
                                      return (
                                        <button
                                          type="button"
                                          key={option.id}
                                          onClick={() => toggleArrivalType(option.id)}
                                          className={`${pillBaseClass} ${
                                            active
                                              ? 'border-blue-300/80 bg-gradient-to-br from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_10px_24px_-12px_rgba(59,130,246,0.55)]'
                                              : 'border-transparent bg-white/70 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                          }`}
                                        >
                                          <span className="inline-flex items-center gap-2">
                                            <span className={`msr msr-thin text-[14px] ${accent}`}>{icon}</span>
                                            <span className="truncate max-w-[140px]">{option.label}</span>
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-[12px] text-slate-400">Aucun type trouvé.</p>
                                )}
                              </section>
                              <section className="space-y-2.5">
                                <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Fournisseur</p>
                                {arrivalSupplierOptions.length ? (
                                  <div className="rounded-[24px] border border-slate-200/80 bg-white/75 px-2 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                    <div className="flex max-h-[180px] flex-col gap-2.5 overflow-y-auto pr-1.5">
                                      {arrivalSupplierOptions.map((option) => {
                                        const active = arrivalFilters.suppliers.includes(option.id)
                                        return (
                                          <button
                                            type="button"
                                            key={option.id}
                                            onClick={() => toggleArrivalSupplier(option.id)}
                                            className={`${listButtonBaseClass} ${
                                              active
                                                ? 'border-blue-300/80 bg-gradient-to-r from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_16px_36px_-20px_rgba(59,130,246,0.65)]'
                                                : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                            }`}
                                          >
                                            <span className="truncate text-left">{option.label}</span>
                                            <span
                                              className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                                                active
                                                  ? 'border-blue-400/80 bg-blue-500 text-white shadow-[0_2px_6px_rgba(59,130,246,0.4)]'
                                                  : 'border-slate-200 text-slate-400 bg-white/80'
                                              }`}
                                              aria-hidden="true"
                                            >
                                              {active ? (
                                                <svg
                                                  viewBox="0 0 20 20"
                                                  className="h-3 w-3"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  strokeWidth="2"
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                >
                                                  <path d="m5 10 3 3 7-7" />
                                                </svg>
                                              ) : (
                                                <span>—</span>
                                              )}
                                            </span>
                                          </button>
                                        )
                                      })}
                                    </div>
                                  </div>
                                ) : (
                                  <p className="mt-2 text-[12px] text-slate-400">Aucun fournisseur répertorié.</p>
                                )}
                              </section>
                            </div>
                            <div className="rounded-2xl bg-white/70 px-5 py-2.5 text-[12px] text-slate-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] flex flex-col items-center gap-1.5">
                              <span>
                                {hasActiveArrivalFilters
                                  ? `${activeArrivalFiltersCount} filtre${activeArrivalFiltersCount > 1 ? 's' : ''} actif${activeArrivalFiltersCount > 1 ? 's' : ''}`
                                  : 'Aucun filtre actif'}
                              </span>
                              {hasActiveArrivalFilters && (
                                <button
                                  type="button"
                                  onClick={clearArrivalFilters}
                                  className="text-[12px] font-semibold text-blue-600 hover:text-blue-700"
                                >
                                  Réinitialiser
                                </button>
                              )}
                            </div>
                          </div>
                        </>
                      )
                    })(),
                    document.body
                  )}
              </>
            )}
            {topTab === 'transfers' && (
              <>
                <div className="relative" ref={transferFiltersRef}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!transferFiltersOpen) updateTransferFilterPopoverCoords()
                      setTransferFiltersOpen((openState) => !openState)
                    }}
                    aria-haspopup="true"
                    aria-expanded={transferFiltersOpen}
                    className={transferFilterButtonClassName}
                  >
                    <svg
                      viewBox="0 0 20 20"
                      className="w-3.5 h-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 6h14M6 10h8M8 14h4" />
                    </svg>
                    <span>Filtrer</span>
                    {hasActiveTransferFilters && (
                      <span
                        data-filter-count
                        className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                      >
                        {activeTransferFiltersCount}
                      </span>
                    )}
                  </button>
                </div>
                {transferFiltersOpen && transferFilterPopoverMetrics &&
                  createPortal(
                    (() => {
                      const {
                        popoverLeft,
                        popoverTop,
                        anchorRect,
                        viewport,
                        buttonBox,
                        buttonScale,
                        buttonStyles,
                        badgeStyles,
                      } = transferFilterPopoverMetrics
                      const hasScale =
                        Math.abs(buttonScale.x - 1) > 0.001 ||
                        Math.abs(buttonScale.y - 1) > 0.001
                      return (
                        <>
                          <div
                            className="fixed inset-0 z-[110] bg-slate-900/15 supports-[backdrop-filter]:bg-slate-900/10 backdrop-blur-[9px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
                            onClick={() => setTransferFiltersOpen(false)}
                          />
                          <div
                            className="fixed z-[122]"
                            style={{
                              left: anchorRect.left,
                              top: anchorRect.top,
                              width: buttonBox.width,
                              height: buttonBox.height,
                              transform: hasScale ? `scale(${buttonScale.x}, ${buttonScale.y})` : undefined,
                              transformOrigin: hasScale ? 'top left' : undefined,
                            }}
                          >
                            <button
                              type="button"
                              className={`${transferFilterButtonClassName} w-full h-full justify-center`}
                              style={{
                                fontSize: buttonStyles?.fontSize,
                                lineHeight: buttonStyles?.lineHeight,
                                gap: buttonStyles?.gap,
                                paddingTop: buttonStyles?.paddingTop,
                                paddingBottom: buttonStyles?.paddingBottom,
                                paddingLeft: buttonStyles?.paddingLeft,
                                paddingRight: buttonStyles?.paddingRight,
                                borderRadius: buttonStyles?.borderRadius,
                              }}
                              onClick={() => setTransferFiltersOpen(false)}
                            >
                              <svg
                                viewBox="0 0 20 20"
                                className="w-3.5 h-3.5"
                                style={{
                                  width: buttonStyles?.iconWidth,
                                  height: buttonStyles?.iconHeight,
                                }}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M3 6h14M6 10h8M8 14h4" />
                              </svg>
                              <span>Filtrer</span>
                              {hasActiveTransferFilters && (
                                <span
                                  data-filter-count
                                  className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                                  style={{
                                    fontSize: badgeStyles?.fontSize,
                                    lineHeight: badgeStyles?.lineHeight,
                                    paddingInline: badgeStyles?.paddingInline,
                                    paddingLeft: badgeStyles?.paddingLeft,
                                    paddingRight: badgeStyles?.paddingRight,
                                    minWidth: badgeStyles?.minWidth,
                                    height: badgeStyles?.height,
                                    borderRadius: badgeStyles?.borderRadius,
                                  }}
                                >
                                  {activeTransferFiltersCount}
                                </span>
                              )}
                            </button>
                          </div>
                          <div
                            ref={transferFilterPopoverRef}
                            className="pointer-events-auto fixed z-[120] w-[520px] origin-top transform -translate-x-1/2 scale-[0.94] rounded-3xl bg-white/75 p-5 text-slate-800 shadow-[0_32px_80px_-32px_rgba(15,23,42,0.55)] ring-1 ring-black/5 backdrop-blur-2xl flex flex-col items-stretch text-center gap-5"
                            style={{
                              left: Math.min(Math.max(popoverLeft, 24), viewport.width - 24),
                              top: popoverTop,
                            }}
                          >
                            <div className="max-h-[368px] w-full space-y-5 overflow-y-auto pr-1.5">
                              <section className="space-y-5">
                                <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-600">Période</p>
                                <div className="grid gap-4 sm:grid-cols-2">
                                  {renderTransferDateField('startDate', 'Début', transferFilters.startDate)}
                                  {renderTransferDateField('endDate', 'Fin', transferFilters.endDate)}
                                </div>
                              </section>
                              <section className="space-y-3">
                                <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-600">Statut</p>
                                <div className="grid grid-cols-4 items-stretch gap-3">
                                  {transferStatusOptions.map((option) => {
                                    const active = transferFilters.statuses.includes(option.id)
                                    const accent = TRANSFER_STATUS_ACCENTS[option.id]
                                    const icon = TRANSFER_STATUS_ICONS[option.id]
                                    return (
                                      <button
                                        type="button"
                                        key={option.id}
                                        onClick={() => toggleTransferStatus(option.id)}
                                        className={`${pillBaseClass} w-full ${
                                          active
                                            ? 'border-blue-300/80 bg-gradient-to-br from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_10px_24px_-12px_rgba(59,130,246,0.55)]'
                                            : 'border-transparent bg-white/70 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                        }`}
                                      >
                                        <span className="inline-flex items-center gap-2">
                                          <span className={`msr msr-thin text-[14px] ${accent}`}>{icon}</span>
                                          <span className="truncate max-w-[140px]">{option.label}</span>
                                        </span>
                                      </button>
                                    )
                                  })}
                                </div>
                              </section>
                              <section className="space-y-3 text-left">
                                <p className="text-center text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-600">Origine</p>
                                <div className="rounded-[24px] border border-slate-200/80 bg-white/80 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                  <div className="grid max-h-[180px] grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5 overflow-y-auto pr-1.5">
                                    {transferFromDepotOptions.length ? (
                                      transferFromDepotOptions.map((option) => {
                                        const active = transferFilters.fromDepots.includes(option.id)
                                        return (
                                          <button
                                            type="button"
                                            key={option.id}
                                            onClick={() => toggleTransferDepot('fromDepots', option.id)}
                                            className={`${listButtonBaseClass} ${
                                              active
                                                ? 'border-blue-300/80 bg-gradient-to-r from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_16px_36px_-20px_rgba(59,130,246,0.65)]'
                                                : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                            }`}
                                          >
                                            <span className="truncate text-left">{option.label}</span>
                                            <span
                                              className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                                                active
                                                  ? 'border-blue-400/80 bg-blue-500 text-white shadow-[0_2px_6px_rgba(59,130,246,0.4)]'
                                                  : 'border-slate-200 text-slate-400 bg-white/80'
                                              }`}
                                              aria-hidden="true"
                                            >
                                              {active ? (
                                                <svg
                                                  viewBox="0 0 20 20"
                                                  className="h-3 w-3"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  strokeWidth="2"
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                >
                                                  <path d="m5 10 3 3 7-7" />
                                                </svg>
                                              ) : (
                                                <span>—</span>
                                              )}
                                            </span>
                                          </button>
                                        )
                                      })
                                    ) : (
                                      <p className="text-[12px] text-slate-400">Aucun dépôt source.</p>
                                    )}
                                  </div>
                                </div>
                              </section>
                              <section className="space-y-3 text-left">
                                <p className="text-center text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-600">Destination</p>
                                <div className="rounded-[24px] border border-slate-200/80 bg-white/80 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                  <div className="grid max-h-[180px] grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5 overflow-y-auto pr-1.5">
                                    {transferToDepotOptions.length ? (
                                      transferToDepotOptions.map((option) => {
                                        const active = transferFilters.toDepots.includes(option.id)
                                        return (
                                          <button
                                            type="button"
                                            key={option.id}
                                            onClick={() => toggleTransferDepot('toDepots', option.id)}
                                            className={`${listButtonBaseClass} ${
                                              active
                                                ? 'border-blue-300/80 bg-gradient-to-r from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_16px_36px_-20px_rgba(59,130,246,0.65)]'
                                                : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                            }`}
                                          >
                                            <span className="truncate text-left">{option.label}</span>
                                            <span
                                              className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                                                active
                                                  ? 'border-blue-400/80 bg-blue-500 text-white shadow-[0_2px_6px_rgba(59,130,246,0.4)]'
                                                  : 'border-slate-200 text-slate-400 bg-white/80'
                                              }`}
                                              aria-hidden="true"
                                            >
                                              {active ? (
                                                <svg
                                                  viewBox="0 0 20 20"
                                                  className="h-3 w-3"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  strokeWidth="2"
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                                >
                                                  <path d="m5 10 3 3 7-7" />
                                                </svg>
                                              ) : (
                                                <span>—</span>
                                              )}
                                            </span>
                                          </button>
                                        )
                                      })
                                    ) : (
                                      <p className="text-[12px] text-slate-400">Aucun dépôt destination.</p>
                                    )}
                                  </div>
                                </div>
                              </section>
                            </div>
                            <div className="flex items-center justify-between rounded-[20px] bg-slate-100/70 px-4 py-2 text-[11px] font-medium text-slate-500">
                              <span>
                                {hasActiveTransferFilters
                                  ? `${activeTransferFiltersCount} filtre${activeTransferFiltersCount > 1 ? 's' : ''} actif${activeTransferFiltersCount > 1 ? 's' : ''}`
                                  : 'Aucun filtre actif'}
                              </span>
                              <button
                                type="button"
                                onClick={clearTransferFilters}
                                className="text-blue-500 transition hover:text-blue-600"
                              >
                                Réinitialiser
                              </button>
                            </div>
                          </div>
                        </>
                      )
                    })(),
                    document.body
                  )}
              </>
            )}
            {/* Dynamic action button by topTab (always blue) */}
            <button
              type="button"
              onClick={() => {
                if (topTab === 'inventory') {
                  return
                }
                if (topTab === 'arrivals') {
                  setEditingArrival(null)
                  setShowArrivalForm(true)
                  return
                }
                if (topTab === 'transfers') {
                  setEditingTransfer(null)
                  setShowTransferForm(true)
                  return
                }
              }}
              className={`inline-flex items-center text-[11px] text-white shadow-sm active:scale-[0.99] focus:outline-none focus:ring-2 bg-[#0f4f92]/70 hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:ring-[#0f4f92]/25 ${
                topTab !== 'inventory' ? 'h-7 rounded-2xl gap-1 px-3' : 'h-7 rounded-2xl gap-1 pl-2 pr-3'
              }`}
            >
              <svg viewBox="0 0 16 16" className={`w-3.5 h-3.5 ${topTab !== 'inventory' ? '' : '-ml-0.5'}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 3v10M3 8h10" />
              </svg>
              {topTab === 'inventory' ? 'Ajustement' : topTab === 'arrivals' ? 'Nouvel arrivage' : topTab === 'transfers' ? 'Nouveau transfert' : 'Nouvel élément'}
            </button>
            {/* Search bar (same design as Contacts) */}
            <div className="relative">
              <svg
                viewBox="0 0 20 20"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500"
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
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="text-[12px] h-7 bg-white/80 border border-slate-300 rounded-2xl pl-7 pr-2 placeholder-slate-500 text-slate-900 outline-none focus:ring-2 focus:ring-slate-300"
                placeholder="Rechercher"
                aria-label="Rechercher"
              />
            </div>
          </div>
        </div>

        {/* Detached sidebar (outside window on the left) - Glassmorphism Effect */}
        {!isFullscreen && (
          <aside ref={sidebarRef} className="absolute -left-[150px] top-[74px] w-[132px] z-20">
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
                {depots.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setTab(d.id)}
                    className={`inline-flex items-center gap-2 px-2 h-[28px] rounded-2xl text-[10.5px] transition-colors w-full justify-start whitespace-nowrap ${
                      tab === d.id
                        ? 'bg-white/65 text-slate-700 font-medium shadow-sm'
                        : inactiveDepotClasses
                    }`}
                    aria-current={tab === d.id}
                  >
                    <span className="msr msr-thin" style={{ fontSize: 'calc(11px * 1.15)' }}>{d.icon}</span>
                    <span className="truncate">{d.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>
        )}

        {/* KPI row across full width (above sidebar grid) */}
        {topTab === 'inventory' ? (
          <div className="mt-4 pt-2 pb-1">
            <div className="grid grid-cols-6 gap-3 px-1">
              {/* Card: Ruptures */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-red-600 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">block</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Ruptures</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-red-600">{kpis.outOfStockCount}</div>
                </div>
              </div>
              {/* Card: Alertes */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-slate-500 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">warning</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Alertes</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-slate-500">{kpis.alertsCount}</div>
                </div>
              </div>
              {/* Card: Coût total */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-slate-500 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">account_balance_wallet</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Coût total</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-slate-500">{formatFr(kpis.totalCost, 2)} DH</div>
                </div>
              </div>
              {/* Card: Valeur Théorique */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-slate-500 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">stacked_bar_chart</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Valeur Théorique</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-slate-500">{formatFr(kpis.totalValue, 2)} DH</div>
                </div>
              </div>
              {/* Card: Bénéfices Théoriques */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-slate-500 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">trending_up</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Bénéfices Théoriques</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-slate-500">{formatFr(kpis.theoreticalProfit, 2)} DH</div>
                </div>
              </div>
              {/* Card: Marge Théorique (%) */}
              <div className="relative rounded-2xl bg-black/[0.035] backdrop-blur-md shadow-sm px-4 py-3 overflow-hidden w-full transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5">
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="w-6 h-6 text-emerald-600 grid place-items-center">
                    <span className="msr msr-thin text-[16px]">percent</span>
                  </div>
                  <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">Marge Théorique</div>
                  <div className="text-[9.6px] leading-5 font-semibold text-emerald-600">{formatFr(kpis.theoreticalMarginPct, 1)} %</div>
                </div>
              </div>
            </div>
          </div>
        ) : topTab === 'arrivals' ? (
          <div className="mt-4 pt-2 pb-1">
            <div className="grid grid-cols-6 gap-3 px-1">
              {arrivalCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setArrivalQuickFilter((prev) => (prev === card.filter ? 'all' : card.filter))}
                  className={`relative rounded-2xl px-4 py-3 overflow-hidden w-full cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 backdrop-blur-md ${
                    arrivalQuickFilter === card.filter
                      ? 'bg-white/95 shadow-md ring-2 ring-blue-200'
                      : 'bg-black/[0.035] backdrop-blur-md shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5'
                  }`}
                >
                  <div className="flex flex-col items-center text-center gap-1">
                    <div className={`w-6 h-6 rounded-lg grid place-items-center ${card.iconClass}`}>
                      <span className="msr msr-thin text-[16px]">{card.icon}</span>
                    </div>
                    <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">{card.label}</div>
                    <div className={`text-[9.6px] leading-5 font-semibold ${card.valueClass}`}>{card.value}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : topTab === 'moves' ? (
          <div className="mt-4 pt-2 pb-1">
            <div className="grid grid-cols-6 gap-3 px-1">
              {movementCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() =>
                    setMovementFilter((prev) => (prev === card.filter ? 'all' : card.filter))
                  }
                  className={`relative rounded-2xl px-4 py-3 overflow-hidden w-full cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 backdrop-blur-md ${
                    movementFilter === card.filter
                      ? 'bg-white/95 shadow-md ring-2 ring-blue-200'
                      : 'bg-black/[0.035] backdrop-blur-md shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5'
                  }`}
                >
                  <div className="flex flex-col items-center text-center gap-1">
                    <div className={`w-6 h-6 rounded-lg grid place-items-center ${card.iconClass}`}>
                      <span className="msr msr-thin text-[16px]">{card.icon}</span>
                    </div>
                    <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">{card.label}</div>
                    <div className={`text-[9.6px] leading-5 font-semibold ${card.valueClass}`}>{card.value}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : topTab === 'transfers' ? (
          <div className="mt-4 pt-2 pb-1">
            <div className="grid grid-cols-6 gap-3 px-1">
              {transferCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    if (card.filter === 'all') {
                      setTransferQuickFilter('all')
                      return
                    }
                    setTransferQuickFilter((prev) => (prev === card.filter ? 'all' : card.filter))
                  }}
                  className={`relative rounded-2xl px-4 py-3 overflow-hidden w-full cursor-pointer transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 backdrop-blur-md ${
                    transferQuickFilter === card.filter && card.filter !== 'all'
                      ? 'bg-white/95 shadow-md ring-2 ring-blue-200'
                      : 'bg-black/[0.035] backdrop-blur-md shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:bg-black/[0.035]5'
                  }`}
                  disabled={card.filter === 'all'}
                  style={card.filter === 'all' ? { cursor: 'default', opacity: 0.9 } : undefined}
                >
                  <div className="flex flex-col items-center text-center gap-1">
                    <div className={`w-6 h-6 rounded-lg grid place-items-center ${card.iconClass}`}>
                      <span className="msr msr-thin text-[16px]">{card.icon}</span>
                    </div>
                    <div className="text-[9.5px] leading-4 text-slate-600 whitespace-nowrap font-semibold">{card.label}</div>
                    <div className={`text-[9.6px] leading-5 font-semibold ${card.valueClass}`}>{card.value}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Main content (table or placeholder) */}
        <div className="px-1 mt-1 pb-3 flex-1 overflow-hidden">
        <section className="relative h-full">
          <div
            ref={scrollRef}
            className="slim-scrollbar h-full overflow-y-auto px-3 pr-5"
            onScroll={handleScroll}
          >
          {topTab === 'inventory' ? (
            <div className="pt-2 overflow-x-hidden">
              <table className="w-full table-fixed text-[11px] leading-[18px] border-separate border-spacing-y-[6px] border-spacing-x-0">
                <colgroup>
                  <col className="w-[8%]" />
                  <col className="w-[34%]" />
                  <col className="w-[18%]" />
                  <col className="w-[8%]" />
                  <col className="w-[8%]" />
                  <col className="w-[12%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <thead className="sticky top-0 text-slate-700">
                  <tr>
                    <th className={`px-2 ${headerCellBase} rounded-l-2xl`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Image</span>
                    </th>
                    <th className={`px-3 ${headerCellBase}`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Nom</span>
                    </th>
                    <th className={`px-3 ${headerCellBase}`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Catégorie</span>
                    </th>
                    <th className={`px-3 ${headerCellBase}`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Alerte</span>
                    </th>
                    <th className={`px-3 ${headerCellBase}`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Stock</span>
                    </th>
                    <th className={`px-3 ${headerCellBase}`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Coût</span>
                    </th>
                    <th className={`px-3 ${headerCellBase} rounded-r-2xl`}>
                      <span className="inline-flex h-full w-full items-center justify-center">Prix</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items
                    .filter((p) => {
                      const q = query.trim().toLowerCase()
                      if (!q) return true
                      return p.name.toLowerCase().includes(q) || (p.barcode || '').toLowerCase().includes(q)
                    })
                    .map((p, idx) => {
                      // Calculer les données pour le dépôt actuel
                      let qty = 0
                      let unitCost = 0
                      let price = 0
                      let alert: number | undefined = undefined

                      if (tab === 'global') {
                        // Dépôt Global : agréger tous les dépôts
                        const allDepots = depots.filter(d => d.id !== 'global')
                        let totalQty = 0
                        let totalCost = 0
                        let totalAlerts = 0
                        let priceSum = 0
                        let priceCount = 0
                        let hasAnyAlert = false

                        allDepots.forEach((depot) => {
                          const depotStock = stocks[p.id]?.[depot.id as DepotId]
                          const depotQty = depotStock?.quantity ?? 0
                          if (depotStock) {
                            totalQty += depotQty
                            totalCost += depotStock.total_cost ?? (depotQty * (depotStock.unit_cost ?? 0))

                            // Moyenne des prix uniquement lorsqu'on a une vente enregistrée
                            if (depotStock.sale_price) {
                              priceSum += depotStock.sale_price
                              priceCount++
                            }
                          }

                          const fallbackAlert = (p.alerts || {})[depot.id as string]
                          const stockAlert = typeof depotStock?.stock_alert === 'number' ? depotStock.stock_alert : undefined
                          const alertValue = stockAlert ?? fallbackAlert
                          if (typeof alertValue === 'number') {
                            totalAlerts += alertValue
                            hasAnyAlert = true
                          }
                        })

                        qty = totalQty
                        unitCost = totalQty > 0 ? totalCost / totalQty : 0
                        price = priceCount > 0 ? priceSum / priceCount : (typeof p.price === 'number' ? p.price : 0)
                        alert = hasAnyAlert ? totalAlerts : undefined
                      } else {
                        // Dépôt spécifique
                        const stockData = stocks[p.id]?.[tab as DepotId]
                        qty = stockData?.quantity ?? 0
                        unitCost = stockData?.unit_cost ?? (typeof p.cost === 'number' ? p.cost : 0)
                        price = stockData?.sale_price ?? (typeof p.price === 'number' ? p.price : 0)
                        const stockAlert = stockData?.stock_alert
                        const productAlert = (p.alerts || {})[tab as string]
                        alert = stockAlert ?? productAlert
                      }

                      const isShaded = idx % 2 === 1
                      const cellBg = isShaded ? 'bg-black/[0.05]' : 'bg-transparent'
                      const hoverBg = isShaded ? 'group-hover:bg-black/[0.08]' : 'group-hover:bg-white/25'
                      return (
                        <tr key={p.id} className="group align-middle">
                          <td className={`h-10 px-2 text-slate-800 text-center transition-colors ${cellBg} ${hoverBg} rounded-l-md`}>
                            <div className="flex h-full items-center justify-center">
                              <div className="w-7 h-7 rounded-md overflow-hidden bg-black/10 shadow-[0_4px_10px_-3px_rgba(15,23,42,0.45)]">
                                {p.image ? (
                                  <img src={p.image} alt="" className="w-full h-full object-cover" />
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="block truncate">{p.name}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-800 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="block truncate">{p.category || '—'}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-800 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>{alert ?? '—'}</td>
                          <td className={`h-10 px-3 text-slate-800 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            {qty > 0 ? formatFr(qty, 0) : '—'}
                          </td>
                          <td className={`h-10 px-3 text-slate-800 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            {unitCost > 0 ? `${formatFr(unitCost, 2)} DH` : '—'}
                          </td>
                          <td className={`h-10 px-3 text-slate-800 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg} rounded-r-md`}>
                            {price > 0 ? `${formatFr(price, 2)} DH` : '—'}
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          ) : topTab === 'arrivals' ? (
            arrivalRows.length ? (
              <div className="pt-2 overflow-x-hidden">
                <table className="w-full table-fixed text-[11px] leading-[18px] border-separate border-spacing-y-[6px] border-spacing-x-0">
                  <colgroup>
                    <col className="w-[14%]" />
                    <col className="w-[20%]" />
                    <col className="w-[22%]" />
                    <col className="w-[22%]" />
                    <col className="w-[10%]" />
                    <col className="w-[12%]" />
                    <col className="w-[8%]" />
                  </colgroup>
                  <thead className="sticky top-0 text-slate-700">
                    <tr>
                      <th className={`px-3 ${headerCellBase} rounded-l-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Date</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">État</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Produit</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Fournisseur</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Quantité</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Coût</span>
                      </th>
                      <th className={`px-3 ${headerCellBase} rounded-r-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {arrivalRows.map((record, idx) => {
                      const isShaded = idx % 2 === 1
                      const cellBg = isShaded ? 'bg-black/[0.05]' : 'bg-transparent'
                      const hoverBg = isShaded ? 'group-hover:bg-black/[0.08]' : 'group-hover:bg-white/25'
                      const formattedDate = formatArrivalDateLabel(record.createdAt)
                      const [datePart, timePart] = formattedDate.split(',')
                      const statusMeta = getArrivalStatusMeta(record)
                      const depotQuantity = tab === 'global' ? record.totalQuantity : record.depotQuantities?.[tab as string] ?? 0
                      const supplierLabel = resolveArrivalSupplierLabel(record)
                      return (
                        <tr key={record.id} className="group align-middle">
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg} rounded-l-md`}>
                            <span className="block font-medium">{datePart?.trim() || formattedDate}</span>
                            {timePart ? <span className="block text-[10px] text-slate-500">{timePart.trim()}</span> : null}
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center gap-1">
                              <span className={`text-[11px] font-medium ${statusMeta.accent}`}>
                                {statusMeta.label}
                              </span>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center">
                              <span className="font-medium truncate max-w-[180px]" title={record.productName}>{record.productName || 'Produit inconnu'}</span>
                              <span className="text-[10px] text-slate-500 truncate max-w-[180px]">{record.productCategory || '—'}</span>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="block truncate max-w-[200px]">{supplierLabel}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="font-semibold">{formatFr(depotQuantity, 0)}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            {record.unitCost ? `${formatFr(record.unitCost, 2)} DH` : '—'}
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg} rounded-r-md`}>
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleArrivalEdit(record)}
                                className="inline-flex h-5 w-5 items-center justify-center text-slate-500 transition hover:text-slate-800"
                                aria-label="Modifier l'arrivage"
                              >
                                <span className="msr msr-thin text-[11px]">edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleArrivalDeleteRequest(record)}
                                className="inline-flex h-5 w-5 items-center justify-center text-slate-500 transition hover:text-slate-800"
                                aria-label="Supprimer l'arrivage"
                              >
                                <span className="msr msr-thin text-[11px]">delete_outline</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : null
          ) : topTab === 'moves' ? (
            movementRows.length ? (
              <div className="pt-2 overflow-x-hidden">
                <table className="w-full table-fixed text-[11px] leading-[18px] border-separate border-spacing-y-[6px] border-spacing-x-0">
                  <colgroup>
                    <col className="w-[18%]" />
                    <col className="w-[22%]" />
                    <col className="w-[28%]" />
                    <col className="w-[18%]" />
                    <col className="w-[14%]" />
                  </colgroup>
                  <thead className="sticky top-0 text-slate-700">
                    <tr>
                      <th className={`px-3 ${headerCellBase} rounded-l-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Date</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Mouvement</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Produit</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Dépôt</span>
                      </th>
                      <th className={`px-3 ${headerCellBase} rounded-r-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Quantité</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {movementRows.map((movement, idx) => {
                      const isShaded = idx % 2 === 1
                      const cellBg = isShaded ? 'bg-black/[0.05]' : 'bg-transparent'
                      const hoverBg = isShaded ? 'group-hover:bg-black/[0.08]' : 'group-hover:bg-white/25'
                      const formattedDate = formatArrivalDateLabel(movement.createdAt)
                      const [datePart, timePart] = formattedDate.split(',')
                      const meta = MOVEMENT_KIND_META[movement.kind] ?? MOVEMENT_KIND_META.arrival
                      const depotLabel =
                        depotLabelMap.get(movement.depotId) ??
                        (movement.depotId === 'global' ? 'Global' : movement.depotId || '—')
                      const counterpart =
                        movement.kind === 'transferIn'
                          ? movement.fromDepot
                          : movement.kind === 'transferOut'
                          ? movement.toDepot
                          : undefined
                      const counterpartLabel = counterpart
                        ? depotLabelMap.get(counterpart) ?? counterpart
                        : ''
                      const quantityPrefix = meta.direction === 'out' ? '−' : '+'
                      const quantityClass = meta.direction === 'out' ? 'text-rose-600' : 'text-emerald-600'
                      const quantityLabel = `${quantityPrefix}${formatFr(movement.quantity, 0)}`
                      const depotExtra =
                        movement.depotId === 'global' && tab === 'global' ? 'Non attribué' : ''
                      return (
                        <tr key={movement.id} className="group align-middle">
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg} rounded-l-md`}>
                            <span className="block font-medium">{datePart?.trim() || formattedDate}</span>
                            {timePart ? <span className="block text-[10px] text-slate-500">{timePart.trim()}</span> : null}
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center gap-1">
                              <span className={`font-medium ${meta.accent}`}>{meta.label}</span>
                              {counterpartLabel ? (
                                <span className="text-[10px] text-slate-500">
                                  {movement.kind === 'transferIn' ? `Depuis ${counterpartLabel}` : `Vers ${counterpartLabel}`}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center gap-1">
                              <span className="font-medium truncate max-w-[200px]" title={movement.productName}>
                                {movement.productName || 'Produit inconnu'}
                              </span>
                              <span className="text-[10px] text-slate-500 truncate max-w-[200px]">
                                {movement.productCategory || '—'}
                              </span>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center gap-1">
                              <span className="font-medium truncate max-w-[160px]">{depotLabel}</span>
                              {depotExtra ? (
                                <span className="text-[10px] text-slate-500">{depotExtra}</span>
                              ) : null}
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg} rounded-r-md`}>
                            <span className={`font-semibold ${quantityClass}`}>{quantityLabel}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex min-h-[140px] items-center justify-center text-center text-[12px] text-slate-500">
                <p>Aucun mouvement enregistré pour ce dépôt.</p>
              </div>
            )
          ) : topTab === 'transfers' ? (
            transferRows.length ? (
              <div className="pt-2 overflow-x-hidden">
                <table className="w-full table-fixed text-[11px] leading-[18px] border-separate border-spacing-y-[6px] border-spacing-x-0">
                  <colgroup>
                    <col className="w-[14%]" />
                    <col className="w-[12%]" />
                    <col className="w-[24%]" />
                    <col className="w-[14%]" />
                    <col className="w-[14%]" />
                    <col className="w-[12%]" />
                    <col className="w-[10%]" />
                  </colgroup>
                  <thead className="sticky top-0 text-slate-700">
                    <tr>
                      <th className={`px-3 ${headerCellBase} rounded-l-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Date</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">État</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Produit</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">De</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Vers</span>
                      </th>
                      <th className={`px-3 ${headerCellBase}`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Quantité</span>
                      </th>
                      <th className={`px-3 ${headerCellBase} rounded-r-2xl`}>
                        <span className="inline-flex h-full w-full items-center justify-center">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {transferRows.map((transfer, idx) => {
                      const isShaded = idx % 2 === 1
                      const cellBg = isShaded ? 'bg-black/[0.05]' : 'bg-transparent'
                      const hoverBg = isShaded ? 'group-hover:bg-black/[0.08]' : 'group-hover:bg-white/25'
                      const formattedDate = formatArrivalDateLabel(transfer.createdAt)
                      const [datePart, timePart] = formattedDate.split(',')
                      const statusLabel = TRANSFER_STATUS_LABELS[transfer.status]
                      const statusAccent = TRANSFER_STATUS_ACCENTS[transfer.status]
                      const fromDepotLabel = depots.find(d => d.id === transfer.fromDepot)?.label || transfer.fromDepot
                      const toDepotLabel = depots.find(d => d.id === transfer.toDepot)?.label || transfer.toDepot
                      return (
                        <tr key={transfer.id} className="group align-middle">
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg} rounded-l-md`}>
                            <span className="block font-medium">{datePart?.trim() || formattedDate}</span>
                            {timePart ? <span className="block text-[10px] text-slate-500">{timePart.trim()}</span> : null}
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center gap-1">
                              <span className={`text-[11px] font-medium ${statusAccent}`}>
                                {statusLabel}
                              </span>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <div className="flex flex-col items-center">
                              <span className="font-medium truncate max-w-[180px]" title={transfer.productName}>{transfer.productName || 'Produit inconnu'}</span>
                              <span className="text-[10px] text-slate-500 truncate max-w-[180px]">{transfer.productCategory || '—'}</span>
                            </div>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="block truncate max-w-[140px]">{fromDepotLabel}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="block truncate max-w-[140px]">{toDepotLabel}</span>
                          </td>
                          <td className={`h-10 px-3 text-slate-900 whitespace-nowrap text-center transition-colors ${cellBg} ${hoverBg}`}>
                            <span className="font-semibold">{formatFr(transfer.quantity, 0)}</span>
                          </td>
                          <td className={`h-10 px-3 text-center transition-colors ${cellBg} ${hoverBg} rounded-r-md`}>
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleTransferEdit(transfer)}
                                className="inline-flex h-5 w-5 items-center justify-center text-slate-500 transition hover:text-slate-800"
                                aria-label="Modifier le transfert"
                              >
                                <span className="msr msr-thin text-[11px]">edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTransferDeleteRequest(transfer)}
                                className="inline-flex h-5 w-5 items-center justify-center text-slate-500 transition hover:text-slate-800"
                                aria-label="Supprimer le transfert"
                              >
                                <span className="msr msr-thin text-[11px]">delete_outline</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : null
          ) : (
            <div className="rounded-2xl bg-white/65 backdrop-blur-md ring-1 ring-black/10 shadow-sm p-6 grid place-items-center min-h-[280px] text-center">
              <div>
                <div className="text-[14px] font-semibold mb-1">{topTabs.find(t => t.id === topTab)?.label}</div>
                <p className="text-[12px] text-slate-600">Bientôt: affichage « {topTabs.find(t => t.id === topTab)?.label} » pour <strong>{depots.find(d => d.id === tab)?.label}</strong>.</p>
              </div>
            </div>
          )}
          </div>
          {scrollMetrics.canScroll ? (
            <div
              ref={trackRef}
              className="absolute inset-y-1 right-[-3px] flex w-6 justify-center"
              onPointerEnter={handleTrackPointerEnter}
              onPointerLeave={handleTrackPointerLeave}
            >
              <div
                className={`pointer-events-auto w-1.5 rounded-full bg-slate-900/35 transition-opacity duration-150 ${draggingScrollbar ? 'cursor-grabbing' : 'cursor-grab'}`}
                style={{
                  height: `${scrollMetrics.thumbHeight}px`,
                  transform: `translateY(${scrollMetrics.thumbTop}px)`,
                  opacity: scrollMetrics.canScroll && (scrollbarActive || hoveringScrollbar || draggingScrollbar) ? 1 : 0,
                }}
                onPointerDown={handleThumbPointerDown}
              />
            </div>
          ) : null}
        </section>
        </div>
      </div>
      </MacWindow>
      {showTransferForm && (
        <TransferFormWindow
          title={editingTransfer ? 'Modifier le transfert' : 'Nouveau transfert'}
          products={items}
          depots={transferDepotOptions}
          onCancel={() => {
            setEditingTransfer(null)
            setShowTransferForm(false)
          }}
          onSubmit={handleTransferSave}
          initialValue={editingTransfer}
          availableStock={transferStockLookup}
        />
      )}
      {showArrivalForm && (
        <ArrivalFormWindow
          open={showArrivalForm}
          depots={depots}
          products={items}
          defaultDepotId={tab}
          onClose={closeArrivalForm}
          onSave={handleArrivalSave}
          initialValue={arrivalFormInitialValue}
        />
      )}
      {pendingDeletion ? (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
          onClick={cancelArrivalDelete}
          role="presentation"
        >
          <div
            className="w-[320px] max-w-[90%] rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-2xl backdrop-blur"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-delete-title"
          >
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-500 shadow-inner">
              <span className="msr msr-thin text-[22px]">warning</span>
            </div>
            <h3 id="inventory-delete-title" className="text-center text-[15px] font-semibold text-slate-900">
              Supprimer cet arrivage ?
            </h3>
            <p className="mt-2 text-center text-[11px] leading-5 text-slate-600">
              Supprimer « {pendingDeletion?.productName || '—'} » retirera définitivement l'arrivage de l'historique.
            </p>
            <div className="mt-3 text-center text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                <span className="msr msr-thin text-[12px]">shopping_bag</span>
                {depots.find((d) => d.id === tab)?.label ?? 'Global'}
              </span>
            </div>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={cancelArrivalDelete}
                className="h-8 rounded-full border border-slate-300 bg-white px-4 text-[12px] font-medium text-slate-600 shadow-sm transition hover:border-slate-400 hover:text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmArrivalDelete}
                className="h-8 rounded-full bg-rose-500 px-4 text-[12px] font-medium text-white shadow-sm transition hover:bg-rose-600"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {pendingTransferDeletion ? (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
          onClick={cancelTransferDelete}
          role="presentation"
        >
          <div
            className="w-[320px] max-w-[90%] rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-2xl backdrop-blur"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-transfer-delete-title"
          >
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-500 shadow-inner">
              <span className="msr msr-thin text-[22px]">delete</span>
            </div>
            <h3 id="inventory-transfer-delete-title" className="text-center text-[15px] font-semibold text-slate-900">
              Supprimer ce transfert ?
            </h3>
            <p className="mt-2 text-center text-[11px] leading-5 text-slate-600">
              Supprimer « {pendingTransferDeletion.productName || '—'} » retirera définitivement le transfert de l'historique.
            </p>
            <div className="mt-3 text-center text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                <span className="msr msr-thin text-[12px]">sync_alt</span>
                {depots.find((d) => d.id === pendingTransferDeletion.fromDepot)?.label ?? pendingTransferDeletion.fromDepot}
                <span className="msr msr-thin text-[12px]">chevron_right</span>
                {depots.find((d) => d.id === pendingTransferDeletion.toDepot)?.label ?? pendingTransferDeletion.toDepot}
              </span>
            </div>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={cancelTransferDelete}
                className="h-8 rounded-full border border-slate-300 bg-white px-4 text-[12px] font-medium text-slate-600 shadow-sm transition hover:border-slate-400 hover:text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmTransferDelete}
                className="h-8 rounded-full bg-rose-500 px-4 text-[12px] font-medium text-white shadow-sm transition hover:bg-rose-600"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
