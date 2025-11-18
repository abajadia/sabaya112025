import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { Select, type Option } from '@/shared/components/Select'
import { NumberInput } from '@/shared/components/NumberInput'
import { formatFr } from '@/shared/utils/number'
import { supabase } from '@/shared/supabase/client'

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

type DepotOption = {
  id: string
  label: string
  icon?: string
}

type ProductOption = {
  id: string
  name: string
  category?: string
  sku?: string
  cost?: number
  price?: number
  supplier?: string
}

type ArrivalFormState = {
  type: ArrivalType
  stage: ArrivalStage
  productId: string
  depotQuantities: Record<string, number>
  supplierId: string
  supplierName: string
  orderReference: string
  unitCost: number
  expectedDate: string
  reason: string
  origin: string
  refundAmount: number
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
  shipmentId?: string
}

export type ArrivalFormResult = ArrivalFormState & {
  totalQuantity: number
  id?: string
}

type StageField = {
  key: keyof ArrivalFormState
  label: string
  type: 'text' | 'textarea' | 'date' | 'number' | 'currency'
  placeholder?: string
  description?: string
}

type ArrivalFormWindowProps = {
  open: boolean
  depots: readonly DepotOption[]
  products: readonly ProductOption[]
  defaultDepotId?: string
  onClose: () => void
  onSave?: (value: ArrivalFormResult) => void
  initialValue?: ArrivalFormResult
}

type CostCalculatorState = {
  supplierPrice: number
  insurance: number
  importVat: number
  labFees: number
  internalTransport: number
  documentation: number
  bankFees: number
  customsDuties: number
  forwardingFees: number
  maritimeTransport: number
  packaging: number
  units: number
}

const SUPPLIER_CATEGORY_REGEX = /fourn/i

function safeLocaleCompare(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true })
}

const normalizeSupplierKey = (value?: string | null): string => {
  if (typeof value !== 'string') return ''
  return value.trim().toLowerCase()
}

const mapSupplierRowsToOptions = (rows: any[]): Option[] => {
  const seen = new Map<string, Option>()
  rows.forEach((entry) => {
    const category = String(entry?.type ?? entry?.category ?? entry?.categorie ?? '').toLowerCase()
    if (!SUPPLIER_CATEGORY_REGEX.test(category)) return
    const rawId = entry?.id ?? entry?.email ?? entry?.tel ?? entry?.phone ?? entry?.uuid
    const id = typeof rawId === 'string' ? rawId.trim() : rawId ? String(rawId) : ''
    if (!id) return
    const labelParts = [entry?.display_name ?? entry?.full_name ?? entry?.nom, entry?.company_name ?? entry?.company ?? entry?.societe]
      .map((part) => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean)
    const label = labelParts.length ? labelParts.join(' · ') : id
    if (!label) return
    const key = id || label.toLowerCase()
    if (!seen.has(key)) {
      seen.set(key, { value: id, label })
    }
  })
  return Array.from(seen.values()).sort((a, b) => safeLocaleCompare(a.label, b.label))
}

const fallbackArrivalReference = (): string => {
  const now = new Date()
  const dateToken = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  return `PO-${dateToken}-${String(now.getTime()).slice(-3)}`
}

const ARRIVAL_REFERENCE_RPC_CACHE_KEY = 'inventory:arrival-reference-rpc-disabled'
const ARRIVAL_REFERENCE_RPC_ENABLED = import.meta.env?.VITE_ENABLE_ARRIVAL_REFERENCE_RPC === 'true'
const arrivalReferenceRpcState = {
  initialized: false,
  supported: true,
}

function isArrivalReferenceRpcSupported(): boolean {
  if (!ARRIVAL_REFERENCE_RPC_ENABLED) return false
  if (arrivalReferenceRpcState.initialized) return arrivalReferenceRpcState.supported
  arrivalReferenceRpcState.initialized = true
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const cached = window.sessionStorage.getItem(ARRIVAL_REFERENCE_RPC_CACHE_KEY)
      arrivalReferenceRpcState.supported = cached !== 'unsupported'
    } catch {
      arrivalReferenceRpcState.supported = true
    }
  }
  return arrivalReferenceRpcState.supported
}

function markArrivalReferenceRpcUnsupported() {
  arrivalReferenceRpcState.initialized = true
  arrivalReferenceRpcState.supported = false
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.setItem(ARRIVAL_REFERENCE_RPC_CACHE_KEY, 'unsupported')
    } catch {
      // ignore write errors (private mode, etc.)
    }
  }
}

function isMissingArrivalReferenceRpcError(error: any): boolean {
  if (!error) return false
  if (error.code === 'PGRST202' || error.code === 'PGRST201') return true
  if (typeof error?.message === 'string' && /generate_arrival_reference/i.test(error.message)) return true
  return error?.status === 404
}

async function requestNextArrivalReference(): Promise<string> {
  if (!isArrivalReferenceRpcSupported()) {
    return fallbackArrivalReference()
  }
  try {
    const { data, error } = await supabase.rpc('generate_arrival_reference')
    if (error) throw error
    if (typeof data === 'string' && data.trim()) return data
    return fallbackArrivalReference()
  } catch (error) {
    if (isMissingArrivalReferenceRpcError(error)) {
      markArrivalReferenceRpcUnsupported()
      console.warn('[ArrivalForm] RPC de référence indisponible, utilisation du fallback local.')
    } else {
      console.error('[ArrivalForm] Référence auto indisponible.', error)
    }
    return fallbackArrivalReference()
  }
}

const orderStages: Array<{ value: ArrivalStage; label: string }> = [
  { value: 'draft', label: 'Brouillon' },
  { value: 'ordered', label: 'Commandée' },
  { value: 'deposit', label: 'Avance' },
  { value: 'paid', label: 'Payée' },
  { value: 'validated', label: 'Validée' },
]

const returnStages: Array<{ value: ArrivalStage; label: string }> = [
  { value: 'initiated', label: 'Initiée' },
  { value: 'received', label: 'Reçue' },
  { value: 'restocked', label: 'Remise en stock' },
]

const generalFieldsByType: Record<ArrivalType, StageField[]> = {
  order: [],
  return: [
    { key: 'origin', label: 'Origine du retour', type: 'text', placeholder: 'Client ou boutique' },
    { key: 'reason', label: 'Motif du retour', type: 'textarea', placeholder: 'Décrire le motif' },
    { key: 'orderReference', label: 'Référence originale', type: 'text' },
  ],
}

const stageFieldsByType: Record<ArrivalType, Record<ArrivalStage, StageField[]>> = {
  order: {
    draft: [{ key: 'expectedDate', label: 'Date estimée', type: 'date' }],
    ordered: [{ key: 'expectedDate', label: 'Date de livraison estimée', type: 'date' }],
    deposit: [],
    paid: [],
    validated: [],
    initiated: [],
    received: [],
    restocked: [],
  },
  return: {
    draft: [],
    ordered: [],
    deposit: [],
    paid: [],
    validated: [],
    initiated: [],
    received: [{ key: 'refundAmount', label: 'Montant remboursé', type: 'currency' }],
    restocked: [],
  },
}

export function ArrivalFormWindow({ open, depots, products, defaultDepotId, onClose, onSave, initialValue }: ArrivalFormWindowProps) {
  const arrivalDepots = useMemo(() => depots.filter((depot) => depot.id !== 'global'), [depots])

  const preferredDepotId = useMemo(() => {
    if (defaultDepotId && arrivalDepots.some((depot) => depot.id === defaultDepotId)) {
      return defaultDepotId
    }
    return arrivalDepots[0]?.id
  }, [defaultDepotId, arrivalDepots])

  const buildDepotQuantities = useCallback(() => {
    const initial: Record<string, number> = {}
    for (const depot of arrivalDepots) {
      initial[depot.id] = 0
    }
    if (preferredDepotId) {
      initial[preferredDepotId] = Math.max(1, initial[preferredDepotId] ?? 0)
    }
    return initial
  }, [arrivalDepots, preferredDepotId])

  const [form, setForm] = useState<ArrivalFormState>(() => ({
    type: 'order',
    stage: 'draft',
    productId: products[0]?.id ?? '',
    depotQuantities: buildDepotQuantities(),
    supplierId: '',
    supplierName: '',
    orderReference: '',
    unitCost: products[0]?.cost ?? 0,
    expectedDate: '',
    reason: '',
    origin: '',
    refundAmount: 0,
    costSupplierPrice: 0,
    costInsurance: 0,
    costImportVat: 0,
    costLabFees: 0,
    costInternalTransport: 0,
    costDocumentation: 0,
    costBankFees: 0,
    costCustomsDuties: 0,
    costForwardingFees: 0,
    costMaritimeTransport: 0,
    costPackaging: 0,
    costUnits: 0,
    shipmentId: undefined,
  }))
  const [showCalculator, setShowCalculator] = useState(false)
  const [errors, setErrors] = useState<{ productId?: string; quantities?: string; supplierId?: string }>({})

  const [supplierOptions, setSupplierOptions] = useState<Option[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const columnSets = [
      'id,display_name,company_name,type,email,phone',
      'id,full_name,company,category,email,phone',
    ]
    let cancelled = false
    const loadSuppliers = async () => {
      for (let index = 0; index < columnSets.length; index += 1) {
        const columns = columnSets[index]
        const { data, error } = await supabase
          .from('contacts')
          .select(columns)
          .order('display_name', { ascending: true })
        if (error) {
          const missingColumn = error.code === '42703'
          if (missingColumn && index < columnSets.length - 1) {
            console.warn('[ArrivalForm] Colonnes contact indisponibles, nouvelle tentative.', { columns, error })
            continue
          }
          console.error('[ArrivalForm] Impossible de charger les fournisseurs.', error)
          if (!cancelled) setSupplierOptions([])
          return
        }
        if (!cancelled) {
          setSupplierOptions(mapSupplierRowsToOptions(data ?? []))
        }
        return
      }
    }
    void loadSuppliers()
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    if (initialValue) {
      const {
        id,
        totalQuantity: _total,
        depotQuantities: initialDepots,
        costSupplierPrice = 0,
        costInsurance = 0,
        costImportVat = 0,
        costLabFees = 0,
        costInternalTransport = 0,
        costDocumentation = 0,
        costBankFees = 0,
        costCustomsDuties = 0,
        costForwardingFees = 0,
        costMaritimeTransport = 0,
        costPackaging = 0,
        costUnits = 0,
        ...rest
      } = initialValue
      const baseQuantities = buildDepotQuantities()
      const mergedDepotQuantities = { ...baseQuantities }
      arrivalDepots.forEach((depot) => {
        const next = initialDepots?.[depot.id]
        if (typeof next === 'number' && Number.isFinite(next)) {
          mergedDepotQuantities[depot.id] = Math.max(0, Math.round(next))
        } else {
          mergedDepotQuantities[depot.id] = 0
        }
      })
      setForm({
        ...rest,
        depotQuantities: mergedDepotQuantities,
        costSupplierPrice,
        costInsurance,
        costImportVat,
        costLabFees,
        costInternalTransport,
        costDocumentation,
        costBankFees,
        costCustomsDuties,
        costForwardingFees,
        costMaritimeTransport,
        costPackaging,
        costUnits,
      })
      setEditingId(id ?? null)
    } else {
      setForm({
        type: 'order',
        stage: 'draft',
        productId: products[0]?.id ?? '',
        depotQuantities: buildDepotQuantities(),
        supplierId: '',
        supplierName: '',
        orderReference: '',
        unitCost: products[0]?.cost ?? 0,
        expectedDate: '',
        reason: '',
        origin: '',
        refundAmount: 0,
        costSupplierPrice: 0,
        costInsurance: 0,
        costImportVat: 0,
        costLabFees: 0,
        costInternalTransport: 0,
        costDocumentation: 0,
        costBankFees: 0,
        costCustomsDuties: 0,
        costForwardingFees: 0,
        costMaritimeTransport: 0,
        costPackaging: 0,
        costUnits: 0,
        shipmentId: undefined,
      })
      setEditingId(null)
    }
    setErrors({})
  }, [open, products, buildDepotQuantities, initialValue, arrivalDepots])

  useEffect(() => {
    if (!open) return
    if (initialValue) return
    if (form.orderReference && form.orderReference.trim()) return
    let cancelled = false
    const assignReference = async () => {
      const reference = await requestNextArrivalReference()
      if (!cancelled) {
        setForm((prev) => ({ ...prev, orderReference: reference }))
      }
    }
    void assignReference()
    return () => {
      cancelled = true
    }
  }, [open, initialValue, form.orderReference])

  const productOptions = useMemo<Option[]>(() => {
    return products.map((p) => ({
      value: p.id,
      label: [p.name, p.category].filter(Boolean).join(' · '),
    }))
  }, [products])

  const selectedProduct = useMemo(() => {
    return products.find((product) => product.id === form.productId)
  }, [products, form.productId])

  const matchSupplierOption = useCallback(
    (value?: string | null) => {
      const normalized = normalizeSupplierKey(value)
      if (!normalized) return undefined
      const equals = (input?: string) => normalizeSupplierKey(input) === normalized
      const partialMatch = (input?: string) => {
        const token = normalizeSupplierKey(input)
        if (!token) return false
        return token === normalized || token.includes(normalized) || normalized.includes(token)
      }
      return supplierOptions.find((option) => {
        if (equals(option.label) || equals(option.value)) return true
        if (partialMatch(option.label) || partialMatch(option.value)) return true
        const segments = option.label
          .split('·')
          .map((segment) => normalizeSupplierKey(segment))
          .filter(Boolean)
        return segments.some((segment) => segment === normalized || segment.includes(normalized) || normalized.includes(segment))
      })
    },
    [supplierOptions]
  )

  useEffect(() => {
    if (!open) return
    if (initialValue) return
    if (!supplierOptions.length) return
    setForm((prev) => {
      if (prev.supplierId) return prev
      const preferred =
        (selectedProduct?.supplier && matchSupplierOption(selectedProduct.supplier)) ?? supplierOptions[0] ?? null
      if (!preferred) return prev
      if (prev.supplierId === preferred.value && prev.supplierName === preferred.label) return prev
      return {
        ...prev,
        supplierId: preferred.value,
        supplierName: preferred.label,
      }
    })
  }, [open, initialValue, supplierOptions, selectedProduct, matchSupplierOption])

  const stageOptions = useMemo(() => {
    if (form.type === 'order') return orderStages
    return returnStages
  }, [form.type])

  const selectedStage = stageOptions.find((stage) => stage.value === form.stage)

  const inputBase = 'w-full h-9 rounded-full bg-white/90 border border-slate-200 px-3 text-[12px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const textAreaBase = 'w-full min-h-[74px] rounded-2xl bg-white/90 border border-slate-200 px-3 py-2 text-[12px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300 resize-none'
  const labelBase = 'block text-[12px] font-medium text-slate-700 mb-1 pl-2'

  const totalQuantity = useMemo(() => {
    return arrivalDepots.reduce((sum, depot) => {
      const value = form.depotQuantities[depot.id] ?? 0
      return sum + Math.max(0, Math.round(value))
    }, 0)
  }, [arrivalDepots, form.depotQuantities])

  const totalEstimated = useMemo(() => {
    const qty = Math.max(0, totalQuantity)
    const unit = Math.max(0, form.unitCost)
    return qty * unit
  }, [totalQuantity, form.unitCost])

  const availableGeneralFields = generalFieldsByType[form.type]

  function updateField<T extends keyof ArrivalFormState>(key: T, value: ArrivalFormState[T]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  function handleTypeChange(nextType: ArrivalType) {
    if (form.type === nextType) return
    const nextStage = (nextType === 'order' ? orderStages[0]?.value : returnStages[0]?.value) ?? form.stage
    setForm((prev) => ({
      ...prev,
      type: nextType,
      stage: nextStage,
    }))
  }

  function handleStageChange(value: string) {
    const stageValue = value as ArrivalStage
    const allowedStages = stageOptions.map((s) => s.value)
    if (!allowedStages.includes(stageValue)) return
    updateField('stage', stageValue)
  }

  function handleSupplierChange(value: string) {
    const option = supplierOptions.find((opt) => opt.value === value)
    setForm((prev) => ({
      ...prev,
      supplierId: value,
      supplierName: option?.label ?? '',
    }))
  }

  function handleDepotQuantityChange(depotId: string, value: number) {
    setForm((prev) => ({
      ...prev,
      depotQuantities: {
        ...prev.depotQuantities,
        [depotId]: Math.max(0, Math.round(value)),
      },
    }))
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextErrors: typeof errors = {}
    if (!form.productId) nextErrors.productId = 'Sélectionnez un produit pour continuer.'
    if (!form.supplierId) nextErrors.supplierId = 'Choisissez un fournisseur.'
    if (!totalQuantity || totalQuantity < 1) nextErrors.quantities = 'Quantité minimale : 1'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    onSave?.({ ...form, totalQuantity, id: editingId ?? undefined })
    onClose()
  }

  function renderField(field: StageField) {
    const { key, label, type, placeholder, description } = field
    const value = form[key]
    const commonProps = {
      id: key,
      placeholder,
      className: type === 'textarea' ? textAreaBase : inputBase,
    }

    switch (type) {
      case 'textarea':
        return (
          <div key={key.toString()}>
            <label htmlFor={key} className={labelBase}>{label}</label>
            <textarea
              {...commonProps}
              value={value as string}
              onChange={(e) => updateField(key, e.target.value as ArrivalFormState[typeof key])}
            />
            {description && <p className="mt-1 text-[11px] text-slate-500 pl-2">{description}</p>}
          </div>
        )
      case 'date':
        return (
          <div key={key.toString()}>
            <label htmlFor={key} className={labelBase}>{label}</label>
            <input
              {...commonProps}
              type="date"
              value={value as string}
              onChange={(e) => updateField(key, e.target.value as ArrivalFormState[typeof key])}
            />
            {description && <p className="mt-1 text-[11px] text-slate-500 pl-2">{description}</p>}
          </div>
        )
      case 'currency':
      case 'number':
        return (
          <div key={key.toString()}>
            <label className={labelBase}>{label}</label>
            <NumberInput
              value={typeof value === 'number' ? value : 0}
              onChange={(n) => updateField(key, n as ArrivalFormState[typeof key])}
              decimals={type === 'currency' ? 2 : 0}
              className={inputBase}
            />
            {description && <p className="mt-1 text-[11px] text-slate-500 pl-2">{description}</p>}
          </div>
        )
      default:
        return (
          <div key={key.toString()}>
            <label htmlFor={key} className={labelBase}>{label}</label>
            <input
              {...commonProps}
              type="text"
              value={value as string}
              onChange={(e) => updateField(key, e.target.value as ArrivalFormState[typeof key])}
            />
            {description && <p className="mt-1 text-[11px] text-slate-500 pl-2">{description}</p>}
          </div>
        )
    }
  }

  if (!open) return null

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
        onClick={onClose}
      />
      <MacWindow
        title={editingId ? 'Modifier l\'arrivage' : 'Nouvel arrivage'}
        dockId="inventory-arrival-form"
        onClose={onClose}
        centerVertically
        centered
        width={540}
        height={416}
        allowOverflow
        draggable={false}
        showTitlebar
        showMinimize={false}
        showMaximize={false}
        compactTitlebar
        zIndex={1000}
      >
        <form className="flex h-full flex-col" onSubmit={handleSubmit}>
          <div className="flex-1 overflow-y-auto px-4 pt-5 pb-4 space-y-4">
            <section className="mx-auto max-w-[500px] rounded-xl border border-white/30 bg-white/40 p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <span className={labelBase}>Type d'arrivage</span>
                  <div className="inline-flex rounded-full bg-white/60 p-1 shadow-sm gap-1">
                    {([
                      { value: 'order', label: 'Commande fournisseur' },
                      { value: 'return', label: 'Retour' },
                    ] satisfies Array<{ value: ArrivalType; label: string }>).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleTypeChange(option.value)}
                        className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${
                          form.type === option.value ? 'bg-slate-800/90 text-white shadow' : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={labelBase}>Étape</label>
                  <Select
                    value={form.stage}
                    onChange={handleStageChange}
                    options={stageOptions.map((stage) => ({ value: stage.value, label: stage.label }))}
                    placeholder="Choisir l'étape"
                  />
                </div>
                <div className="col-span-2">
                  <label className={labelBase}>Produit</label>
                  <Select
                    value={form.productId}
                    onChange={(value) => {
                      const nextId = value as ArrivalFormState['productId']
                      updateField('productId', nextId)
                      const matched = products.find((p) => p.id === nextId)
                      if (matched) {
                        if (typeof matched.cost === 'number' && matched.cost >= 0) {
                          updateField('unitCost', matched.cost)
                        }
                        const suggestedSupplier = matchSupplierOption(matched.supplier)
                        if (suggestedSupplier) {
                          setForm((prev) => ({
                            ...prev,
                            supplierId: suggestedSupplier.value,
                            supplierName: suggestedSupplier.label,
                          }))
                        }
                      }
                    }}
                    options={productOptions.length ? productOptions : [{ value: '', label: 'Aucun produit disponible' }]}
                    placeholder="Choisir un produit"
                  />
                  {errors.productId && <p className="mt-1 text-[11px] text-rose-600 pl-2">{errors.productId}</p>}
                </div>
                <div>
                  <label className={labelBase}>Fournisseur</label>
                  <Select
                    value={form.supplierId}
                    onChange={handleSupplierChange}
                    options={supplierOptions.length ? supplierOptions : [{ value: '', label: 'Aucun fournisseur disponible' }]}
                    placeholder="Choisir un fournisseur"
                  />
                  {supplierOptions.length === 0 && (
                    <p className="mt-1 text-[11px] text-slate-500 pl-2">
                      Ajoutez des fournisseurs dans Contacts pour les retrouver ici.
                    </p>
                  )}
                  {errors.supplierId && <p className="mt-1 text-[11px] text-rose-600 pl-2">{errors.supplierId}</p>}
                </div>
                <div>
                  <label className={labelBase}>Référence commande</label>
                  <input
                    type="text"
                    value={form.orderReference}
                    readOnly
                    className={`${inputBase} cursor-default select-all bg-slate-50`}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 pl-2">Générée automatiquement chaque jour.</p>
                </div>
                <div className="col-span-2">
                  <label className={labelBase}>Répartition par dépôt</label>
                  {arrivalDepots.length ? (
                    <div className="space-y-2">
                      {arrivalDepots.map((depot) => (
                        <div
                          key={depot.id}
                          className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white/80 px-3 py-2"
                        >
                          <div className="flex items-center gap-2 text-[12px] text-slate-600">
                            {depot.icon ? (
                              <span className="msr msr-thin text-[14px] text-slate-500">{depot.icon}</span>
                            ) : null}
                            <span className="font-medium text-slate-700">{depot.label}</span>
                          </div>
                          <NumberInput
                            value={form.depotQuantities[depot.id] ?? 0}
                            onChange={(value) => handleDepotQuantityChange(depot.id, value)}
                            decimals={0}
                            min={0}
                            className={`${inputBase} max-w-[110px] text-center`}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500 pl-2">Aucun dépôt individuel disponible.</p>
                  )}
                  {errors.quantities && <p className="mt-2 text-[11px] text-rose-600 pl-2">{errors.quantities}</p>}
                  <div className="mt-2 flex items-center justify-between pl-2 text-[11px] text-slate-500">
                    <span>Total : {formatFr(totalQuantity, 0)} unités</span>
                    <button
                      type="button"
                      onClick={() => setShowCalculator(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white/90 px-3 text-[11px] text-slate-600 hover:border-slate-300"
                    >
                      <span className="msr msr-thin text-[14px]">calculate</span>
                      Calcul coût
                    </button>
                  </div>
                </div>
                <div>
                  <label className={labelBase}>Coût unitaire (DH)</label>
                  <NumberInput
                    value={form.unitCost}
                    onChange={(value) => updateField('unitCost', value)}
                    decimals={2}
                    min={0}
                    className={inputBase}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 pl-2">Total estimé : {formatFr(totalEstimated, 2)} DH</p>
                </div>
              </div>
            </section>

            {availableGeneralFields.length ? (
              <section className="mx-auto max-w-[500px] rounded-xl border border-white/30 bg-white/40 p-4">
                <h3 className="text-[13px] font-semibold text-slate-700 mb-3">Informations complémentaires</h3>
                <div className="grid grid-cols-2 gap-3">
                  {availableGeneralFields.map((field) => renderField(field))}
                </div>
              </section>
            ) : null}

          </div>
          <div className="flex-none px-5 py-3 border-t border-black/10 bg-white/40 backdrop-blur-sm rounded-b-2xl flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-4 rounded-full bg-rose-500/90 text-white text-[12px] shadow-sm hover:bg-rose-600/90 focus:outline-none focus:ring-2 focus:ring-rose-200"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded-full bg-emerald-500/90 text-white text-[12px] shadow-sm hover:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-200"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </MacWindow>

      {showCalculator && (
        <CostCalculatorWindow
          quantity={totalQuantity}
          baseUnitCost={form.unitCost}
          initialState={{
            supplierPrice: form.costSupplierPrice,
            insurance: form.costInsurance,
            importVat: form.costImportVat,
            labFees: form.costLabFees,
            internalTransport: form.costInternalTransport,
            documentation: form.costDocumentation,
            bankFees: form.costBankFees,
            customsDuties: form.costCustomsDuties,
            forwardingFees: form.costForwardingFees,
            maritimeTransport: form.costMaritimeTransport,
            packaging: form.costPackaging,
            units: form.costUnits || totalQuantity,
          }}
          onClose={() => setShowCalculator(false)}
          onApply={(unitCost, breakdown, _summary) => {
            setForm((prev) => {
              const costUnits = Math.max(1, Math.round(breakdown.units || totalQuantity || 1))
              return {
                ...prev,
                unitCost,
                costSupplierPrice: breakdown.supplierPrice,
                costInsurance: breakdown.insurance,
                costImportVat: breakdown.importVat,
                costLabFees: breakdown.labFees,
                costInternalTransport: breakdown.internalTransport,
                costDocumentation: breakdown.documentation,
                costBankFees: breakdown.bankFees,
                costCustomsDuties: breakdown.customsDuties,
                costForwardingFees: breakdown.forwardingFees,
                costMaritimeTransport: breakdown.maritimeTransport,
                costPackaging: breakdown.packaging,
                costUnits,
              }
            })
            setShowCalculator(false)
          }}
        />
      )}
    </>,
    document.body,
  )
}

function CostCalculatorWindow({
  quantity,
  baseUnitCost,
  initialState,
  onClose,
  onApply,
}: {
  quantity: number
  baseUnitCost: number
  initialState?: Partial<CostCalculatorState>
  onClose: () => void
  onApply: (unitCost: number, breakdown: CostCalculatorState, summaryNote?: string) => void
}) {
  const [state, setState] = useState<CostCalculatorState>(() => {
    const initialUnits = Math.max(1, Math.round((initialState?.units ?? quantity ?? 1)))
    const baseSupplierPrice = baseUnitCost * initialUnits
    return {
      supplierPrice: initialState?.supplierPrice ?? baseSupplierPrice,
      insurance: initialState?.insurance ?? 0,
      importVat: initialState?.importVat ?? 0,
      labFees: initialState?.labFees ?? 0,
      internalTransport: initialState?.internalTransport ?? 0,
      documentation: initialState?.documentation ?? 0,
      bankFees: initialState?.bankFees ?? 0,
      customsDuties: initialState?.customsDuties ?? 0,
      forwardingFees: initialState?.forwardingFees ?? 0,
      maritimeTransport: initialState?.maritimeTransport ?? 0,
      packaging: initialState?.packaging ?? 0,
      units: initialUnits,
    }
  })

  useEffect(() => {
    setState((prev) => {
      const prevUnits = Math.max(1, prev.units || 1)
      const prevAutoSupplier = baseUnitCost * prevUnits
      const shouldSyncSupplier = Math.abs(prev.supplierPrice - prevAutoSupplier) < 0.01
      const inferredUnits = Math.max(1, Math.round(quantity || 1))
      const shouldUpdateUnits = prev.units === 0 || prev.units === inferredUnits
      const nextUnits = shouldUpdateUnits ? inferredUnits : prevUnits
      return {
        ...prev,
        units: nextUnits,
        supplierPrice: shouldSyncSupplier ? baseUnitCost * nextUnits : prev.supplierPrice,
      }
    })
  }, [quantity, baseUnitCost])

  const totalCost = useMemo(() => {
    return (
      state.supplierPrice +
      state.insurance +
      state.importVat +
      state.labFees +
      state.internalTransport +
      state.documentation +
      state.bankFees +
      state.customsDuties +
      state.forwardingFees +
      state.maritimeTransport +
      state.packaging
    )
  }, [
    state.supplierPrice,
    state.insurance,
    state.importVat,
    state.labFees,
    state.internalTransport,
    state.documentation,
    state.bankFees,
    state.customsDuties,
    state.forwardingFees,
    state.maritimeTransport,
    state.packaging,
  ])

  const unitCost = useMemo(() => {
    const units = Math.max(1, Math.round(state.units || 1))
    return units ? totalCost / units : 0
  }, [totalCost, state.units])

  const inputBase = 'w-full h-9 rounded-full bg-white/90 border border-slate-200 px-3 text-[12px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const labelBase = 'block text-[12px] font-medium text-slate-700 mb-1 pl-2'

  const handleApply = useCallback(() => {
    const units = Math.max(1, Math.round(state.units || 1))
    const fieldLabels: Array<[keyof CostCalculatorState, string]> = [
      ['supplierPrice', "Prix d'achat fournisseur"],
      ['insurance', 'Assurances'],
      ['importVat', "TVA à l'importation"],
      ['labFees', 'Frais de laboratoire'],
      ['internalTransport', 'Transport interne'],
      ['documentation', 'Frais de documentation'],
      ['bankFees', 'Frais bancaires'],
      ['customsDuties', 'Droits de douane'],
      ['forwardingFees', 'Frais de transitaire'],
      ['maritimeTransport', 'Transport maritime/aérien'],
      ['packaging', 'Emballage'],
    ]
    const summaryLines: string[] = [
      `Nombre d'unités : ${units}`,
      ...fieldLabels
        .map(([key, label]) => ({ value: state[key], label }))
        .filter(({ value }) => (value ?? 0) > 0)
        .map(({ value, label }) => `${label} : ${formatFr(value ?? 0, 2)} DH`),
      `Total réparti : ${formatFr(totalCost, 2)} DH`,
      `Coût unitaire recalculé : ${formatFr(unitCost, 2)} DH`,
    ]
    onApply(unitCost, { ...state }, summaryLines.join('\n'))
  }, [state, totalCost, unitCost, onApply])

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[1100] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[7px] backdrop-saturate-125 backdrop-contrast-95 backdrop-brightness-105"
        onClick={onClose}
      />
      <MacWindow
        title="Calculateur de coût"
        dockId="inventory-cost-calculator"
        onClose={onClose}
        width={480}
        height={420}
        centerVertically
        allowOverflow
        centered
        draggable={false}
        showTitlebar
        showMinimize={false}
        showMaximize={false}
        compactTitlebar
        zIndex={1101}
      >
        <div className="flex h-full flex-col">
          <div className="flex-1 overflow-y-auto px-5 pt-5 pb-4 space-y-4">
            <section className="rounded-2xl border border-white/35 bg-white/55 p-5 shadow-[0_18px_45px_-30px_rgba(15,23,42,0.35)]">
              <div className="mb-4">
                <h2 className="text-[13px] font-semibold text-slate-700">Coût unitaire (calculé)</h2>
                <p className="mt-1 text-[11px] text-slate-500">Renseignez les montants totaux de votre expédition puis indiquez le nombre d’unités reçues.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
                <div className="space-y-3">
                  <div>
                    <label className={labelBase}>Prix d'achat fournisseur</label>
                    <NumberInput
                      value={state.supplierPrice}
                      onChange={(value) => setState((prev) => ({ ...prev, supplierPrice: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Assurances</label>
                    <NumberInput
                      value={state.insurance}
                      onChange={(value) => setState((prev) => ({ ...prev, insurance: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>TVA à l'importation</label>
                    <NumberInput
                      value={state.importVat}
                      onChange={(value) => setState((prev) => ({ ...prev, importVat: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Frais de laboratoire</label>
                    <NumberInput
                      value={state.labFees}
                      onChange={(value) => setState((prev) => ({ ...prev, labFees: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Transport interne</label>
                    <NumberInput
                      value={state.internalTransport}
                      onChange={(value) => setState((prev) => ({ ...prev, internalTransport: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Frais de documentation</label>
                    <NumberInput
                      value={state.documentation}
                      onChange={(value) => setState((prev) => ({ ...prev, documentation: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className={labelBase}>Frais bancaires</label>
                    <NumberInput
                      value={state.bankFees}
                      onChange={(value) => setState((prev) => ({ ...prev, bankFees: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Droits de douane</label>
                    <NumberInput
                      value={state.customsDuties}
                      onChange={(value) => setState((prev) => ({ ...prev, customsDuties: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Frais de transitaire</label>
                    <NumberInput
                      value={state.forwardingFees}
                      onChange={(value) => setState((prev) => ({ ...prev, forwardingFees: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Transport maritime/aérien</label>
                    <NumberInput
                      value={state.maritimeTransport}
                      onChange={(value) => setState((prev) => ({ ...prev, maritimeTransport: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Emballage</label>
                    <NumberInput
                      value={state.packaging}
                      onChange={(value) => setState((prev) => ({ ...prev, packaging: Math.max(0, value) }))}
                      decimals={2}
                      min={0}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Nombre d'unités</label>
                    <NumberInput
                      value={state.units}
                      onChange={(value) => setState((prev) => ({ ...prev, units: Math.max(1, Math.round(value || 0)) }))}
                      decimals={0}
                      min={1}
                      className={`${inputBase} text-center`}
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200/70 bg-white/70 px-5 py-3">
            <div>
              <div className="text-[11px] font-medium text-slate-500">Total répartition</div>
              <div className="text-[13px] font-semibold text-slate-800">{formatFr(totalCost, 2)} DH</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 rounded-full border border-slate-300 bg-white px-4 text-[12px] font-medium text-slate-600 shadow-sm transition hover:border-slate-400 hover:text-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="h-8 rounded-full bg-emerald-500 px-4 text-[12px] font-medium text-white shadow-sm transition hover:bg-emerald-600"
              >
                Appliquer
              </button>
            </div>
          </div>
        </div>
      </MacWindow>
    </>,
    document.body,
  )
}
