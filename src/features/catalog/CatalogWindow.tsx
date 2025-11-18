import { ConfirmDeleteDialog } from '@/shared/components/ConfirmDeleteDialog'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { Select } from '@/shared/components/Select'
import type { Option } from '@/shared/components/Select'
import { NumberInput } from '@/shared/components/NumberInput'
import { formatFr } from '@/shared/utils/number'
import { useAuth } from '@/shared/auth/AuthProvider'
import { supabase } from '@/shared/supabase/client'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'

type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type StockMap = Record<string, number>
type ProductStock = {
  total: number
  depots: Record<string, number>
}
type Product = {
  id: string
  name: string
  shopify_name?: string
  shopifyAliases?: string[]
  barcode?: string
  category?: string
  supplier?: string
  price?: number
  image?: string
  alerts?: StockMap
  stock?: ProductStock
}
type ProductPayload = Omit<Product, 'id' | 'stock'>

type PackItem = {
  productId: string
  quantity: number
}

type Pack = {
  id: string
  name: string
  shopify_name?: string
  price?: number
  image?: string
  items: PackItem[]
  discount?: number
  original_price?: number
}

type PackPayload = Omit<Pack, 'id'>

type ProductFilters = {
  categories: string[]
  suppliers: string[]
}

type FilterPopoverMetrics = {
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

const DEFAULT_FILTERS: ProductFilters = {
  categories: [],
  suppliers: [],
}

const CATEGORY_COLOR_CLASSES = [
  'bg-sky-500/80',
  'bg-violet-500/80',
  'bg-rose-500/80',
  'bg-amber-500/80',
  'bg-emerald-500/80',
  'bg-indigo-500/80',
  'bg-teal-500/80',
]

const productCategoryDotClass = (value: string) => {
  const paletteSize = CATEGORY_COLOR_CLASSES.length
  if (!value || !paletteSize) return 'bg-slate-400/80'
  const normalized = value.trim().toLowerCase()
  let hash = 0
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) % paletteSize
  }
  return CATEGORY_COLOR_CLASSES[Math.abs(hash) % paletteSize] ?? 'bg-slate-400/80'
}

const CROP_VIEWPORT = 280

type CropState = {
  src: string
  naturalWidth: number
  naturalHeight: number
  zoom: number
  offset: { x: number; y: number }
  box: number
}

const normalizeAliasList = (value: unknown): string[] => {
  if (!value) return []
  const entries = Array.isArray(value)
    ? value
    : typeof value === 'string'
    ? [value]
    : []
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of entries) {
    const raw =
      typeof entry === 'string'
        ? entry
        : typeof (entry as { alias?: string })?.alias === 'string'
        ? (entry as { alias?: string }).alias ?? ''
        : ''
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

export function CatalogWindow({ open, openSignal = 0, onClose }: Props) {
  const { session, loading: authLoading } = useAuth()
  const [minimized, setMinimized] = useState(false)
  const [query, setQuery] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [editing, setEditing] = useState<Product | null>(null)
  const [packs, setPacks] = useState<Pack[]>([])
  const [editingPack, setEditingPack] = useState<Pack | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [supplierContacts, setSupplierContacts] = useState<Option[]>([])
  const [pendingProductDelete, setPendingProductDelete] = useState<Product | null>(null)
  const [pendingPackDelete, setPendingPackDelete] = useState<Pack | null>(null)
  const [blockedProductDelete, setBlockedProductDelete] = useState<{ product: Product; packs: Pack[] } | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [scrollbarRightOffset, setScrollbarRightOffset] = useState(-3)
  const productTabs = ['Produits', 'Packs'] as const
  const [activeTab, setActiveTab] = useState<(typeof productTabs)[number]>('Produits')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState<ProductFilters>(() => ({ ...DEFAULT_FILTERS }))
  const filtersRef = useRef<HTMLDivElement | null>(null)
  const filterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [filterPopoverMetrics, setFilterPopoverMetrics] = useState<FilterPopoverMetrics | null>(null)
  const unsupportedColumnsRef = useRef<Set<string>>(new Set())
  const unsupportedPackColumnsRef = useRef<Set<string>>(new Set())
  const aliasRelationDisabledRef = useRef(false)
  const packItemsRelationDisabledRef = useRef(false)
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  const parseMaybeNumber = (value: any): number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : undefined
    }
    return undefined
  }

  const normalizeNumberField = (value: any): number | null => {
    const parsed = parseMaybeNumber(value)
    return typeof parsed === 'number' ? parsed : null
  }

  const normalizeOptionalString = (value?: string | null): string | null => {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length ? trimmed : null
  }

  const mapSupplierContacts = useCallback(
    (rows: any[]): Option[] => {
      const seen = new Map<string, Option>()
      rows.forEach((row) => {
        const rawCategory = String(row?.category ?? row?.type ?? '').toLowerCase()
        if (!rawCategory.includes('fourn')) return
        const company = typeof row?.company === 'string'
          ? row.company.trim()
          : typeof row?.company_name === 'string'
          ? row.company_name.trim()
          : typeof row?.societe === 'string'
          ? row.societe.trim()
          : ''
        const fullName = typeof row?.full_name === 'string'
          ? row.full_name.trim()
          : typeof row?.display_name === 'string'
          ? row.display_name.trim()
          : typeof row?.nom === 'string'
          ? row.nom.trim()
          : ''
        const label = company || fullName
        if (!label) return
        const rawId = row?.id ?? row?.ID ?? row?.uuid ?? row?.email ?? row?.phone ?? row?.tel ?? null
        const id = rawId ? String(rawId) : null
        const key = id ?? label.toLowerCase()
        if (seen.has(key)) return
        seen.set(key, { value: id ?? label, label })
      })
      return Array.from(seen.values()).sort((a, b) =>
        a.label.localeCompare(b.label, 'fr', { sensitivity: 'base', numeric: true })
      )
    },
    []
  )

  const sanitizeAlerts = (input?: StockMap | Record<string, number> | null): Record<string, number> | null => {
    if (!input || typeof input !== 'object') return null
    const result: Record<string, number> = {}
    for (const [key, raw] of Object.entries(input)) {
      const parsed = parseMaybeNumber(raw)
      if (typeof parsed === 'number') {
        const safe = Math.max(0, Math.round(parsed))
        result[key] = safe
      }
    }
    return Object.keys(result).length ? result : null
  }

  const parseDepotStock = (input: any): Record<string, number> => {
    if (!input || typeof input !== 'object') return {}
    const record = input as Record<string, unknown>
    const result: Record<string, number> = {}
    Object.entries(record).forEach(([key, value]) => {
      const parsed = parseMaybeNumber(value)
      if (typeof parsed === 'number') {
        result[key] = Math.max(0, parsed)
      }
    })
    return result
  }

  const mapStockRowToSnapshot = (row: any, existing?: ProductStock): ProductStock | undefined => {
    if (!row) return existing
    const quantityRaw = parseMaybeNumber(row.quantity_on_hand ?? row.total_quantity)
    const quantity = typeof quantityRaw === 'number' ? quantityRaw : 0
    const depotKey = (row.warehouse?.name ?? row.warehouse?.type ?? row.warehouse_id ?? 'Dépot').toString()
    const snapshot: ProductStock = existing ?? { total: 0, depots: {} }
    snapshot.total += quantity
    snapshot.depots[depotKey] = (snapshot.depots[depotKey] ?? 0) + quantity
    return snapshot
  }

  const sumAlertThresholds = (alerts?: StockMap): number => {
    if (!alerts) return 0
    return Object.values(alerts).reduce((acc, raw) => {
      const parsed = parseMaybeNumber(raw)
      if (typeof parsed === 'number') {
        return acc + Math.max(0, parsed)
      }
      return acc
    }, 0)
  }

  const formatQuantity = (value: number): string => {
    const safe = Number.isFinite(value) ? Math.max(0, value) : 0
    const decimals = Number.isInteger(safe) ? 0 : 2
    return formatFr(safe, decimals)
  }

  const STOCK_INDICATOR_DEFAULT = {
    className: 'bg-slate-300/65',
    title: 'Stock non disponible',
  } as const

  const computeProductStockIndicator = (product?: Product | null) => {
    if (!product) return STOCK_INDICATOR_DEFAULT
    const totalRaw = product.stock?.total
    if (totalRaw === undefined || totalRaw === null) return STOCK_INDICATOR_DEFAULT
    const total = Number(totalRaw)
    if (!Number.isFinite(total)) return STOCK_INDICATOR_DEFAULT
    const safeTotal = Math.max(0, total)
    if (safeTotal <= 0) {
      return { className: 'bg-rose-500/65', title: 'Rupture de stock' }
    }
    const alertTotal = sumAlertThresholds(product.alerts)
    if (alertTotal > 0 && safeTotal <= alertTotal) {
      return {
        className: 'bg-amber-400/65',
        title: `Stock ${formatQuantity(safeTotal)} ≤ alerte ${formatQuantity(alertTotal)}`,
      }
    }
    if (alertTotal > 0) {
      return {
        className: 'bg-emerald-500/65',
        title: `Stock ${formatQuantity(safeTotal)} > alerte ${formatQuantity(alertTotal)}`,
      }
    }
    return {
      className: 'bg-emerald-500/65',
      title: `Stock ${formatQuantity(safeTotal)}`,
    }
  }

  const mapRowToProduct = (row: any, fallback?: Partial<Product>, fallbackId?: string): Product => {
    const fromRow = (prop: string) => row && row[prop] !== undefined ? row[prop] : undefined
    const fallbackAny = fallback || {}
    const alerts = fromRow('stock_alerts')
    let computedAlerts: StockMap | undefined
    if (alerts && typeof alerts === 'object') {
      const sanitizedAlerts = sanitizeAlerts(alerts)
      if (sanitizedAlerts) {
        computedAlerts = { ...(fallbackAny.alerts as Record<string, number> | undefined), ...sanitizedAlerts } as StockMap
      } else if (fallbackAny.alerts) {
        computedAlerts = fallbackAny.alerts as StockMap
      }
    } else if (fallbackAny.alerts) {
      computedAlerts = fallbackAny.alerts as StockMap
    }

    const aliasEntries: string[] = Array.isArray(row?.product_shopify_aliases)
      ? row.product_shopify_aliases.map((alias: any) => alias?.alias ?? alias?.alias_text ?? '').filter(Boolean)
      : Array.isArray(row?.product_aliases)
      ? row.product_aliases.map((alias: any) => alias?.alias_text ?? '').filter(Boolean)
      : []
    const aliasesFromRow = normalizeAliasList(aliasEntries)
    const fallbackAliases = Array.isArray((fallbackAny as any).shopifyAliases)
      ? ((fallbackAny as any).shopifyAliases as string[])
      : []
    const shopifyAliases = aliasesFromRow.length ? aliasesFromRow : fallbackAliases

    const categoryField = fromRow('category')
    const supplierField = fromRow('supplier')
    const categoryValue =
      typeof categoryField === 'string'
        ? categoryField
        : typeof categoryField?.name === 'string'
          ? categoryField.name
          : (fromRow('category_name') as string | undefined)
    const supplierValue =
      typeof supplierField === 'string'
        ? supplierField
        : typeof supplierField?.display_name === 'string'
          ? supplierField.display_name
          : (fromRow('supplier_name') as string | undefined)

    return {
      id: String(fromRow('id') ?? fallbackAny.id ?? fallbackId ?? Date.now()),
      name: (fromRow('name') ?? fallbackAny.name ?? '') as string,
      shopify_name: (fromRow('shopify_name') ?? fallbackAny.shopify_name) as string | undefined,
      shopifyAliases,
      barcode: (fromRow('barcode') ?? fallbackAny.barcode) as string | undefined,
      category: categoryValue ?? (fallbackAny.category as string | undefined),
      supplier: supplierValue ?? (fallbackAny.supplier as string | undefined),
      price: parseMaybeNumber(fromRow('price_ttc')) ?? fallbackAny.price,
      image: (fromRow('image_url') ?? fallbackAny.image) as string | undefined,
      alerts: (computedAlerts ?? (fallbackAny as any).alerts) as StockMap | undefined,
      stock: (fallbackAny as any).stock as ProductStock | undefined,
    }
  }

  const buildSupabaseRecord = (payload: ProductPayload, opts?: { id?: string }) => {
    const skip = unsupportedColumnsRef.current
    const record: Record<string, any> = { name: (payload.name ?? '').trim() }
    if (opts?.id) record.id = opts.id

    const assign = (column: string, value: any) => {
      if (skip.has(column)) return
      if (value === undefined) return
      record[column] = value
    }

    assign('shopify_name', normalizeOptionalString(payload.shopify_name))
    assign('barcode', normalizeOptionalString(payload.barcode))
    assign('price_ttc', normalizeNumberField((payload as any).price))
    assign('image_url', typeof payload.image === 'string' && payload.image.trim() ? payload.image : null)
    assign('category', normalizeOptionalString(payload.category))
    assign('supplier_name', normalizeOptionalString(payload.supplier))
    assign('stock_alerts', payload.alerts && Object.keys(payload.alerts).length ? payload.alerts : null)

    return record
  }

  const extractMissingColumn = (error: any): string | null => {
    if (!error) return null
    const message = [error.message, error.details].filter(Boolean).join(' ')
    if (!message) return null
    if (error.code && error.code !== '42703' && !/does not exist/i.test(message)) return null
    const match = message.match(/column "([^"]+)"/i)
    return match ? match[1] : null
  }

  const isRelationMissing = (error: any, relation: string): boolean => {
    if (!error || !relation) return false
    const haystack = [error.message, error.details, error.statusText, error.body]
      .filter((part) => typeof part === 'string' && part.length > 0)
      .join(' ')
      .toLowerCase()
    if (!haystack && typeof error.status === 'number' && error.status === 404) return true
    if (error.code === '42P01') return true
    const normalized = relation.toLowerCase().replace(/"/g, '')
    if (!normalized.length) return false
    if (haystack.includes('relationship between') && haystack.includes(normalized)) return true
    return (
      haystack.includes(`relation "${normalized}" does not exist`) ||
      haystack.includes(`relation ${normalized} does not exist`) ||
      haystack.includes(`table "${normalized}" does not exist`)
    )
  }

  const isFunctionMissing = (error: any, functionName: string): boolean => {
    if (!error || !functionName) return false
    if (error.code === '42883') return true
    const haystack = [error.message, error.details, error.hint, error.statusText, error.body]
      .filter((part) => typeof part === 'string' && part.length > 0)
      .join(' ')
      .toLowerCase()
    if (!haystack) return false
    const normalized = functionName.toLowerCase().replace(/"/g, '')
    return (
      haystack.includes(`function ${normalized}`) && haystack.includes('does not exist')
    )
  }

  const markUnsupportedColumn = (column: string): boolean => {
    if (!column) return false
    const current = unsupportedColumnsRef.current
    if (current.has(column)) return false
    current.add(column)
    console.warn(`Colonne Supabase non disponible (${column}), tentative sans ce champ.`)
    return true
  }

  const persistProductAliases = async (productId: string, aliases?: string[] | null) => {
    if (!productId || aliasRelationDisabledRef.current) return
    const normalized = normalizeAliasList(aliases)
    try {
      const { error: deleteError } = await supabase.from('product_aliases').delete().eq('product_id', productId)
      if (deleteError) {
        if (isRelationMissing(deleteError, 'product_aliases')) {
          aliasRelationDisabledRef.current = true
          return
        }
        throw deleteError
      }
      if (!normalized.length) return
      const payload = normalized.map((alias_text) => ({ product_id: productId, alias_text }))
      const { error: upsertError } = await supabase
        .from('product_aliases')
        .upsert(payload, { onConflict: 'product_id,alias_text' })
      if (upsertError) {
        if (isRelationMissing(upsertError, 'product_aliases')) {
          aliasRelationDisabledRef.current = true
          return
        }
        throw upsertError
      }
    } catch (error) {
      console.warn('Impossible de synchroniser les alias Shopify (produit).', error)
    }
  }

  const fetchProductAliases = useCallback(
    async (productIds: string[]) => {
      const ids = Array.from(
        new Set(
          productIds
            .map((value) => (typeof value === 'string' ? value.trim() : ''))
            .filter((value) => value.length > 0)
        )
      )
      if (!ids.length) return new Map<string, string[]>()
      try {
        const { data, error } = await supabase
          .from('product_aliases')
          .select('product_id, alias_text')
          .in('product_id', ids)
        if (error) throw error
        const bucket = new Map<string, string[]>()
        ;(data ?? []).forEach((row: any) => {
          const productId = typeof row?.product_id === 'string' ? row.product_id : null
          const aliasText = typeof row?.alias_text === 'string' ? row.alias_text : null
          if (!productId || !aliasText) return
          const list = bucket.get(productId) ?? []
          list.push(aliasText)
          bucket.set(productId, list)
        })
        const normalized = new Map<string, string[]>()
        bucket.forEach((aliases, productId) => {
          const list = normalizeAliasList(aliases)
          if (list.length) normalized.set(productId, list)
        })
        return normalized
      } catch (err) {
        if (!isRelationMissing(err, 'product_aliases')) {
          console.warn('Impossible de charger les alias produits séparément.', err)
        }
        return new Map<string, string[]>()
      }
    },
    [supabase]
  )

  const fetchPackItems = useCallback(
    async (packIds: string[]) => {
      const ids = Array.from(
        new Set(
          packIds
            .map((value) => (typeof value === 'string' ? value.trim() : ''))
            .filter((value) => value.length > 0)
        )
      )
      if (!ids.length) return new Map<string, PackItem[]>()
      try {
        const { data, error } = await supabase
          .from('pack_items')
          .select('pack_id, product_id, quantity')
          .in('pack_id', ids)
        if (error) throw error
        const bucket = new Map<string, any[]>()
        ;(data ?? []).forEach((row: any) => {
          const packId = typeof row?.pack_id === 'string' ? row.pack_id : null
          if (!packId) return
          const list = bucket.get(packId) ?? []
          list.push({ productId: row?.product_id, quantity: row?.quantity })
          bucket.set(packId, list)
        })
        const normalized = new Map<string, PackItem[]>()
        bucket.forEach((rows, packId) => {
          const sanitized = sanitizePackItems(rows)
          if (sanitized.length) normalized.set(packId, sanitized)
        })
        return normalized
      } catch (err) {
        if (!isRelationMissing(err, 'pack_items')) {
          console.warn('Impossible de charger les lignes de pack séparément.', err)
        }
        return new Map<string, PackItem[]>()
      }
    },
    [supabase]
  )

  const insertRemoteProduct = async (payload: ProductPayload) => {
    while (true) {
      const row = buildSupabaseRecord(payload)
      const { data, error } = await supabase
        .from('products')
        .insert(row)
        .select()
        .maybeSingle()
      if (error) {
        const missing = extractMissingColumn(error)
        if (missing && markUnsupportedColumn(missing)) continue
        throw error
      }
      if (data?.id) {
        await persistProductAliases(String(data.id), payload.shopifyAliases)
      }
      return data
    }
  }

  const updateRemoteProduct = async (id: string, payload: ProductPayload) => {
    while (true) {
      const row = buildSupabaseRecord(payload)
      const { data, error } = await supabase
        .from('products')
        .update(row)
        .eq('id', id)
        .select()
        .maybeSingle()
      if (error) {
        const missing = extractMissingColumn(error)
        if (missing && markUnsupportedColumn(missing)) continue
        throw error
      }
      await persistProductAliases(id, payload.shopifyAliases)
      return data
    }
  }

  const sanitizePackItems = (input: any, fallback?: PackItem[]): PackItem[] => {
    if (!input) return fallback ? [...fallback] : []
    const arr = Array.isArray(input) ? input : []
    const result: PackItem[] = []
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object') continue
      const productId = typeof (raw as any).productId === 'string'
        ? (raw as any).productId
        : typeof (raw as any).product_id === 'string'
          ? (raw as any).product_id
          : typeof (raw as any).id === 'string'
            ? (raw as any).id
            : typeof (raw as any).product === 'string'
              ? (raw as any).product
              : undefined
      if (!productId) continue
      const parsedQuantity = parseMaybeNumber((raw as any).quantity)
      const quantity = typeof parsedQuantity === 'number' && parsedQuantity > 0 ? parsedQuantity : 1
      result.push({ productId, quantity: Math.round(quantity) })
    }
    if (!result.length && fallback?.length) return [...fallback]
    return result
  }

  const mapRowToPack = (row: any, fallback?: Partial<Pack>, fallbackId?: string): Pack => {
    const fromRow = (prop: string) => (row && row[prop] !== undefined ? row[prop] : undefined)
    const fallbackAny = fallback || {}
    const rawItems = fromRow('items') ?? fromRow('products') ?? row?.pack_items ?? (row && row.items_json)
    const mergedItems = sanitizePackItems(rawItems, fallbackAny.items as PackItem[] | undefined)

    return {
      id: String(fromRow('id') ?? fallbackAny.id ?? fallbackId ?? Date.now()),
      name: (fromRow('name') ?? fallbackAny.name ?? '') as string,
      shopify_name: (fromRow('shopify_name') ?? fallbackAny.shopify_name) as string | undefined,
      price: parseMaybeNumber(fromRow('price_ttc')) ?? fallbackAny.price,
      image: (fromRow('photo_url') ?? fallbackAny.image) as string | undefined,
      items: mergedItems,
    }
  }

  const buildPackRecord = (payload: PackPayload, opts?: { id?: string }) => {
    const skip = unsupportedPackColumnsRef.current
    const record: Record<string, any> = { name: (payload.name ?? '').trim() }
    if (opts?.id) record.id = opts.id

    const assign = (column: string, value: any) => {
      if (skip.has(column)) return
      if (value === undefined) return
      record[column] = value
    }

    assign('price_ttc', normalizeNumberField((payload as any).price))
    assign('shopify_name', normalizeOptionalString((payload as any).shopify_name))
    assign('photo_url', typeof payload.image === 'string' && payload.image.trim() ? payload.image : null)

    return record
  }

  const markUnsupportedPackColumn = (column: string): boolean => {
    if (!column) return false
    const current = unsupportedPackColumnsRef.current
    if (current.has(column)) return false
    current.add(column)
    console.warn(`Colonne Supabase non disponible pour packs (${column}), tentative sans ce champ.`)
    return true
  }

  const insertRemotePack = async (payload: PackPayload) => {
    const items = sanitizePackItems(payload.items ?? [])
    while (true) {
      const row = buildPackRecord(payload)
      const { data, error } = await supabase
        .from('packs')
        .insert(row)
        .select()
        .maybeSingle()
      if (error) {
        const missing = extractMissingColumn(error)
        if (missing && markUnsupportedPackColumn(missing)) continue
        throw error
      }
      if (data?.id && !packItemsRelationDisabledRef.current) {
        try {
          const deleteResult = await supabase.from('pack_items').delete().eq('pack_id', data.id)
          if (deleteResult.error) throw deleteResult.error
          if (items.length) {
            const insertResult = await supabase
              .from('pack_items')
              .insert(items.map((item) => ({ pack_id: data.id, product_id: item.productId, quantity: item.quantity })))
            if (insertResult.error) throw insertResult.error
          }
        } catch (err) {
          if (isRelationMissing(err, 'pack_items')) {
            packItemsRelationDisabledRef.current = true
          } else {
            throw err
          }
        }
      }
      return data
    }
  }

  const updateRemotePack = async (id: string, payload: PackPayload) => {
    const items = sanitizePackItems(payload.items ?? [])
    while (true) {
      const row = buildPackRecord(payload, { id })
      const { data, error } = await supabase
        .from('packs')
        .upsert(row, { onConflict: 'id' })
        .select()
        .maybeSingle()
      if (error) {
        const missing = extractMissingColumn(error)
        if (missing && markUnsupportedPackColumn(missing)) continue
        throw error
      }
      if (!packItemsRelationDisabledRef.current) {
        try {
          const deleteResult = await supabase.from('pack_items').delete().eq('pack_id', id)
          if (deleteResult.error) throw deleteResult.error
          if (items.length) {
            const insertResult = await supabase
              .from('pack_items')
              .insert(items.map((item) => ({ pack_id: id, product_id: item.productId, quantity: item.quantity })))
            if (insertResult.error) throw insertResult.error
          }
        } catch (err) {
          if (isRelationMissing(err, 'pack_items')) {
            packItemsRelationDisabledRef.current = true
          } else {
            throw err
          }
        }
      }
      return data
    }
  }

  const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

  const isRlsDenied = (err: any) => {
    if (!err) return false
    const msg = [err.message, err.details].filter(Boolean).join(' ')
    return /row level security/i.test(msg) || err.code === 'PGRST301' || err.code === '42501'
  }

  const requestProductDelete = useCallback(
    (product: Product) => {
      setPendingProductDelete(null)
      setBlockedProductDelete(null)
      const referencing = packs.filter((pack) =>
        (pack.items ?? []).some((item) => String(item.productId) === String(product.id))
      )
      if (referencing.length) {
        setBlockedProductDelete({ product, packs: referencing })
        return
      }
      setPendingProductDelete(product)
    },
    [packs]
  )

  const requestPackDelete = useCallback((pack: Pack) => {
    setPendingPackDelete(pack)
  }, [])

  const deleteProduct = useCallback(
    async (product: Product) => {
      try {
        const { error } = await supabase.from('products').delete().eq('id', product.id)
        if (error) throw error
      } catch (err) {
        console.warn('Suppression Supabase échouée, suppression locale.', err)
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id))
      setEditing((prev) => (prev && prev.id === product.id ? null : prev))
    },
    [setProducts, setEditing]
  )

  const detachPackFromSales = useCallback(
    async (packId: string) => {
      const tryRpcDetach = async (): Promise<boolean> => {
        try {
          const { error } = await supabase.rpc('detach_pack_from_sales', { p_pack_id: packId })
          if (error) throw error
          return true
        } catch (err) {
          if (isFunctionMissing(err, 'detach_pack_from_sales')) return false
          console.warn('RPC Supabase detach_pack_from_sales échoué.', err)
          return false
        }
      }

      return tryRpcDetach()
    },
    [supabase]
  )

  const deletePackViaRpc = useCallback(
    async (packId: string) => {
      try {
        const { data, error } = await supabase.rpc('delete_pack_with_cleanup', { p_pack_id: packId })
        if (error) throw error
        return { ok: Boolean(data), missing: false as const, error: undefined as unknown }
      } catch (err) {
        if (isFunctionMissing(err, 'delete_pack_with_cleanup')) {
          return { ok: false, missing: true as const, error: undefined as unknown }
        }
        console.warn('RPC delete_pack_with_cleanup échouée.', err)
        return { ok: false, missing: false as const, error: err }
      }
    },
    [supabase]
  )

  const deletePack = useCallback(
    async (pack: Pack) => {
      let remoteRemoved = false
      try {
        const rpcResult = await deletePackViaRpc(pack.id)
        if (rpcResult.ok) {
          remoteRemoved = true
        } else {
          if (!rpcResult.missing && rpcResult.error) {
            console.warn('Suppression RPC du pack échouée, fallback client.', rpcResult.error)
          }
          const detached = await detachPackFromSales(pack.id)
          if (!detached) {
            console.warn('Impossible de détacher le pack des ventes avant suppression. La suppression peut échouer.')
          }
          const { error } = await supabase.from('packs').delete().eq('id', pack.id).select()
          if (error) throw error
          remoteRemoved = true
        }
      } catch (err) {
        console.warn('Suppression Supabase du pack échouée.', err)
      }

      setPacks((prev) => prev.filter((pk) => pk.id !== pack.id))
      setEditingPack((prev) => (prev && prev.id === pack.id ? null : prev))

      void remoteRemoved
    },
    [supabase, detachPackFromSales, deletePackViaRpc]
  )

  const confirmProductDeletion = useCallback(async () => {
    if (!pendingProductDelete) return
    setDeletePending(true)
    try {
      await deleteProduct(pendingProductDelete)
    } finally {
      setDeletePending(false)
      setPendingProductDelete(null)
    }
  }, [pendingProductDelete, deleteProduct])

  const confirmPackDeletion = useCallback(async () => {
    if (!pendingPackDelete) return
    setDeletePending(true)
    try {
      await deletePack(pendingPackDelete)
    } finally {
      setDeletePending(false)
      setPendingPackDelete(null)
    }
  }, [pendingPackDelete, deletePack])

  useEffect(() => {
    if (open) setMinimized(false)
  }, [open])

  useEffect(() => {
    if (open) setMinimized(false)
  }, [openSignal])

  useEffect(() => {
    if (!open || authLoading) return
    let cancelled = false

    const load = async () => {
      try {
        const { data, error } = await supabase
          .from('contacts')
          .select('id, display_name, company_name, type, email, phone, city, note')
          .order('display_name', { ascending: true })
        if (error) throw error
        if (!cancelled) setSupplierContacts(mapSupplierContacts(data ?? []))
      } catch (err) {
        console.warn('Impossible de charger les fournisseurs depuis Supabase.', err)
        if (!cancelled) setSupplierContacts([])
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [authLoading, open, mapSupplierContacts])

  useEffect(() => {
    // charger depuis Supabase quand la fenêtre s'ouvre
    if (!open || authLoading) return
    setLoading(true)
    ;(async () => {
      try {
        const productsPromise = (async () => {
          const baseColumns = 'id,name,shopify_name,barcode,price_ttc,image_url,category,supplier_name,stock_alerts'
          let includeAliases = !aliasRelationDisabledRef.current
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const columns = includeAliases
              ? `${baseColumns}, product_aliases(alias_text)`
              : baseColumns
            const response = await supabase
              .from('products')
              .select(columns)
              .order('created_at', { ascending: false })
              .limit(100)
            if (
              response.error &&
              includeAliases &&
              (isRelationMissing(response.error, 'product_aliases') ||
                isRelationMissing(response.error, 'product_shopify_aliases'))
            ) {
              aliasRelationDisabledRef.current = true
              includeAliases = false
              continue
            }
            return response
          }
          return supabase
            .from('products')
            .select(baseColumns)
            .order('created_at', { ascending: false })
            .limit(100)
        })()

        const stockPromise = supabase
          .from('stock_levels')
          .select('product_id, warehouse_id, quantity_on_hand, warehouse:warehouses(name,type)')
          .limit(1000)

        const [productResponse, stockResponse] = await Promise.all([productsPromise, stockPromise])

        const { data: productRows, error: productError } = productResponse
        if (productError) throw productError

        let aliasFallback: Map<string, string[]> | null = null
        if (aliasRelationDisabledRef.current && Array.isArray(productRows) && productRows.length > 0) {
          aliasFallback = await fetchProductAliases(
            productRows
              .map((row: any) => (typeof row?.id === 'string' ? row.id : null))
              .filter((value): value is string => typeof value === 'string' && value.length > 0)
          )
        }

        if (stockResponse?.error) {
          console.warn('[Catalogue] Échec du chargement du stock depuis Supabase.', stockResponse.error)
        }

        const stockAvailable = !stockResponse?.error && Array.isArray(stockResponse?.data)
        const stockByProduct = new Map<string, ProductStock>()
        if (stockAvailable && Array.isArray(stockResponse?.data)) {
          stockResponse.data.forEach((row: any) => {
            const productId = row?.product_id ? String(row.product_id) : null
            if (!productId) return
            const previous = stockByProduct.get(productId)
            const snapshot = mapStockRowToSnapshot(row, previous)
            if (snapshot) stockByProduct.set(productId, snapshot)
          })
        }

        const mapped: Product[] = (productRows ?? []).map((r: any) => {
          const fallback: Partial<Product> = {}
          if (aliasFallback?.size) {
            const aliases = aliasFallback.get(String(r?.id))
            if (aliases?.length) fallback.shopifyAliases = aliases
          }
          const product = mapRowToProduct(r, fallback)
          const snapshot = stockByProduct.get(String(product.id))
          if (snapshot) {
            product.stock = snapshot
          } else if (stockAvailable && !product.stock) {
            product.stock = { total: 0, depots: {} }
          }
          return product
        })

        setProducts(mapped)
      } catch (err) {
        console.error('Chargement Supabase échoué.', err)
      } finally {
        setLoading(false)
      }
    })()
  }, [authLoading, open, session?.user?.id])

  useEffect(() => {
    if (!open || authLoading) return
    ;(async () => {
      try {
        const packResponse = await (async () => {
          const baseColumns = 'id, name, shopify_name, price_ttc, photo_url'
          let includeItems = !packItemsRelationDisabledRef.current
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const columns = includeItems
              ? `${baseColumns}, pack_items(product_id, quantity)`
              : baseColumns
            const response = await supabase
              .from('packs')
              .select(columns)
              .order('created_at', { ascending: false })
              .limit(100)
            if (response.error && includeItems && isRelationMissing(response.error, 'pack_items')) {
              packItemsRelationDisabledRef.current = true
              includeItems = false
              continue
            }
            return response
          }
          return supabase
            .from('packs')
            .select(baseColumns)
            .order('created_at', { ascending: false })
            .limit(100)
        })()

        const { data, error } = packResponse
        if (error) throw error

        let packItemsFallback: Map<string, PackItem[]> | null = null
        if (packItemsRelationDisabledRef.current && Array.isArray(data) && data.length > 0) {
          packItemsFallback = await fetchPackItems(
            data
              .map((row: any) => (typeof row?.id === 'string' ? row.id : null))
              .filter((value): value is string => typeof value === 'string' && value.length > 0)
          )
        }

        const mapped: Pack[] = (data ?? []).map((entry: any) => {
          let fallback: Partial<Pack> | undefined
          if (packItemsFallback?.size) {
            const fallbackItems = packItemsFallback.get(String(entry?.id))
            if (fallbackItems?.length) fallback = { items: fallbackItems }
          }
          return mapRowToPack({ ...entry, items: entry.pack_items }, fallback)
        })
        setPacks(
          mapped.map((pk) => ({
            ...pk,
            items: Array.isArray(pk.items) ? pk.items : [],
            shopify_name: pk.shopify_name,
          }))
        )
      } catch (err) {
        console.error('Chargement Supabase des packs échoué.', err)
      }
    })()
  }, [authLoading, open, session?.user?.id, supabase])

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent('catalog-products:updated'))
  }, [products])

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter((p) => {
      const category = (p.category ?? '').trim()
      const supplier = (p.supplier ?? '').trim()
      if (filters.categories.length && !filters.categories.includes(category)) return false
      if (filters.suppliers.length && !filters.suppliers.includes(supplier)) return false
      if (!q) return true
      const shopifyName = (p.shopify_name ?? '').toLowerCase()
      const aliasMatch = Array.isArray(p.shopifyAliases)
        ? p.shopifyAliases.some((alias) => alias.toLowerCase().includes(q))
        : false
      return (
        p.name.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (shopifyName ? shopifyName.includes(q) : false) ||
        aliasMatch
      )
    })
  }, [products, query, filters])

  const productLookup = useMemo(() => {
    const map = new Map<string, Product>()
    for (const product of products) map.set(String(product.id), product)
    return map
  }, [products])

  const filteredPacks = useMemo(() => {
    const q = query.trim().toLowerCase()
    const requiresCategory = filters.categories.length > 0
    const requiresSupplier = filters.suppliers.length > 0
    const shouldApplyFilters = requiresCategory || requiresSupplier

    const matchesFilters = (pack: Pack) => {
      if (!shouldApplyFilters) return true
      const items = Array.isArray(pack.items) ? pack.items : []
      if (!items.length) return false
      let categoryOk = !requiresCategory
      let supplierOk = !requiresSupplier
      for (const item of items) {
        const product = productLookup.get(String(item.productId))
        if (!product) continue
        if (requiresCategory && !categoryOk) {
          const category = (product.category ?? '').trim()
          if (category && filters.categories.includes(category)) categoryOk = true
        }
        if (requiresSupplier && !supplierOk) {
          const supplier = (product.supplier ?? '').trim()
          if (supplier && filters.suppliers.includes(supplier)) supplierOk = true
        }
        if (categoryOk && supplierOk) break
      }
      return categoryOk && supplierOk
    }

    return packs.filter((pack) => {
      if (!matchesFilters(pack)) return false
      if (!q) return true
      const nameMatch = (pack.name || '').toLowerCase().includes(q)
      if (nameMatch) return true
      if (!pack.items?.length) return false
      return pack.items.some((item) => {
        const product = productLookup.get(String(item.productId))
        if (!product) return false
        return (product.name || '').toLowerCase().includes(q)
      })
    })
  }, [packs, query, productLookup, filters])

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
  } = useMacScrollbar({ dependencies: [filteredProducts.length, filteredPacks.length, activeTab, isFullscreen] })

  const activeFiltersCount = useMemo(() => filters.categories.length + filters.suppliers.length, [filters])
  const hasActiveFilters = activeFiltersCount > 0

  const categoryOptions = useMemo(() => {
    const set = new Set<string>()
    products.forEach((product) => {
      const value = (product.category ?? '').trim()
      if (value) set.add(value)
    })
    packs.forEach((pack) => {
      (pack.items ?? []).forEach((item) => {
        const product = productLookup.get(String(item.productId))
        const value = (product?.category ?? '').trim()
        if (value) set.add(value)
      })
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))
  }, [products, packs, productLookup])

  const supplierOptions = useMemo(() => {
    const set = new Set<string>()
    products.forEach((product) => {
      const value = (product.supplier ?? '').trim()
      if (value) set.add(value)
    })
    packs.forEach((pack) => {
      (pack.items ?? []).forEach((item) => {
        const product = productLookup.get(String(item.productId))
        const value = (product?.supplier ?? '').trim()
        if (value) set.add(value)
      })
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true }))
  }, [products, packs, productLookup])

  const pillBaseClass =
    'rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all duration-200 ease-out shadow-[0_2px_6px_rgba(15,23,42,0.08)] backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'
  const listButtonBaseClass =
    'flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-[13px] font-medium transition-all duration-200 ease-out shadow-[0_1px_4px_rgba(15,23,42,0.08)] bg-white/80 backdrop-blur-sm hover:-translate-y-0.5 active:translate-y-0'

  const filterButtonClassName = `inline-flex items-center gap-1 h-7 px-3 rounded-2xl border text-[12px] transition-colors ${
    filtersOpen || hasActiveFilters
      ? 'border-blue-400 bg-white text-blue-600 shadow-sm'
      : 'border-slate-300 bg-white/80 text-slate-900 shadow-sm hover:bg-white'
  }`

  const updateFilterPopoverCoords = useCallback(() => {
    if (typeof window === 'undefined') return
    const anchorEl = filtersRef.current
    if (!anchorEl) return
    const anchor = anchorEl.getBoundingClientRect()
    const button = anchorEl.querySelector('button') as HTMLButtonElement | null
    let buttonStyles: FilterPopoverMetrics['buttonStyles'] = null
    let badgeStyles: FilterPopoverMetrics['badgeStyles'] = null
    let buttonBox: FilterPopoverMetrics['buttonBox'] | null = null
    let buttonScale: FilterPopoverMetrics['buttonScale'] | null = null
    if (button) {
      const computed = window.getComputedStyle(button)
      const icon = button.querySelector('svg') as SVGElement | null
      const iconComputed = icon ? window.getComputedStyle(icon) : null
      buttonStyles = {
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        gap: computed.columnGap || computed.gap,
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
          paddingInline: badgeComputed.paddingInline,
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

    setFilterPopoverMetrics({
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

  const toggleListFilter = useCallback((key: keyof ProductFilters, value: string) => {
    setFilters((prev) => {
      const list = prev[key]
      const exists = list.includes(value)
      const next = exists ? list.filter((item) => item !== value) : [...list, value]
      return { ...prev, [key]: next }
    })
  }, [])

  const clearFilters = useCallback(() => {
    setFilters(() => ({ ...DEFAULT_FILTERS }))
  }, [])

  useEffect(() => {
    if (!filtersOpen) return
    function onDocClick(ev: MouseEvent) {
      const target = ev.target as Node
      if (filtersRef.current?.contains(target)) return
      if (filterPopoverRef.current?.contains(target)) return
      setFiltersOpen(false)
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setFiltersOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [filtersOpen])

  useEffect(() => {
    if (!filtersOpen) {
      setFilterPopoverMetrics(null)
      return
    }
    updateFilterPopoverCoords()
    const handle = () => updateFilterPopoverCoords()
    window.addEventListener('resize', handle)
    window.addEventListener('scroll', handle, true)
    return () => {
      window.removeEventListener('resize', handle)
      window.removeEventListener('scroll', handle, true)
    }
  }, [filtersOpen, updateFilterPopoverCoords])

  const updateScrollbarOffset = useCallback(() => {
    if (!sectionRef.current) {
      setScrollbarRightOffset(-3)
      return
    }
    const sectionNode = sectionRef.current
    const gridNode = gridRef.current
    if (!gridNode) {
      setScrollbarRightOffset(-3)
      return
    }
    const cards = Array.from(gridNode.querySelectorAll('[data-product-card-inner="true"]')) as HTMLElement[]
    if (!cards.length) {
      setScrollbarRightOffset(-3)
      return
    }

    let maxRight = Number.NEGATIVE_INFINITY
    for (const card of cards) {
      const rect = card.getBoundingClientRect()
      if (rect.right > maxRight) maxRight = rect.right
    }

    const sectionRect = sectionNode.getBoundingClientRect()
    const gap = sectionRect.right - maxRight
    if (!Number.isFinite(gap) || gap <= 0) {
      setScrollbarRightOffset(-3)
      return
    }

    const trackWidth = 24 // matches tailwind w-6
    const minSpacingFromCard = 10
    const minSpacingFromEdge = 10
    const usableGap = gap - trackWidth - minSpacingFromCard - minSpacingFromEdge
    if (!Number.isFinite(usableGap)) {
      setScrollbarRightOffset(-3)
      return
    }
    if (usableGap <= 0) {
      const clampToEdge = Math.max(minSpacingFromEdge, gap - trackWidth - minSpacingFromCard)
      setScrollbarRightOffset(Math.max(0, Math.round(clampToEdge)))
      return
    }
    const edgeWeight = 0
    const offset = minSpacingFromEdge + usableGap * edgeWeight
    setScrollbarRightOffset(Math.max(0, Math.round(offset)))
  }, [activeTab])

  useLayoutEffect(() => {
    let raf: number | null = null
    const run = () => {
      updateScrollbarOffset()
      raf = null
    }
    raf = window.requestAnimationFrame(run)
    return () => {
      if (raf != null) window.cancelAnimationFrame(raf)
    }
  }, [filteredProducts, filteredPacks, activeTab, isFullscreen, updateScrollbarOffset])

  useEffect(() => {
    window.addEventListener('resize', updateScrollbarOffset)
    return () => window.removeEventListener('resize', updateScrollbarOffset)
  }, [updateScrollbarOffset])

  const isProductsTab = activeTab === 'Produits'
  const displayItems = (isProductsTab ? filteredProducts : filteredPacks) as Array<Product | Pack>
  const emptyMessage = query.trim()
    ? 'Aucun élément ne correspond à cette recherche.'
    : ''

  if (!open || minimized) return null

  return (
    <>
      <MacWindow
        title="Catalogue"
        dockId="catalog"
        centerVertically
        onClose={onClose}
        onMinimize={() => setMinimized(true)}
        onLayoutChange={({ maximized }) => setIsFullscreen(maximized)}
        allowOverflow
      >
      <div className="flex h-full flex-col pl-6 pr-4">
        <div className="flex items-center justify-between py-2">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center rounded-2xl bg-black/5 p-0.5">
              {productTabs.map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`h-7 px-3 text-[12px] rounded-2xl transition-colors ${
                    activeTab === tab ? 'bg-white/70 text-slate-900 shadow' : 'text-slate-700 hover:bg-black/10'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isProductsTab ? (
              <NewProductButton
                supplierOptions={supplierContacts}
                onCreate={async (payload) => {
                  try {
                    const data = await insertRemoteProduct(payload)
                    if (data) {
                      const fallback: Partial<Product> = { ...payload, stock: { total: 0, depots: {} } }
                      const p = mapRowToProduct(data, fallback)
                      if (!p.stock) p.stock = { total: 0, depots: {} }
                      setProducts((prev) => [p, ...prev])
                    }
                  } catch (err) {
                    console.error('Insertion Supabase échouée.', err)
                  }
                }}
              />
            ) : (
              <NewPackButton
                products={products}
                onCreate={async (payload) => {
                  try {
                    const data = await insertRemotePack(payload)
                    if (data) {
                      const pack = mapRowToPack(data, { ...payload })
                      setPacks((prev) => [pack, ...prev])
                    }
                  } catch (err) {
                    console.error('Insertion Supabase des packs échouée.', err)
                  }
                }}
              />
            )}
            <div className="relative" ref={filtersRef}>
              <button
                type="button"
                aria-label="Filtrer les produits"
                aria-haspopup="true"
                aria-expanded={filtersOpen}
                className={filterButtonClassName}
                onClick={() => {
                  if (!filtersOpen) updateFilterPopoverCoords()
                  setFiltersOpen((openState) => !openState)
                }}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="w-3.5 h-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 5h14M6 10h8M8 15h4" />
                </svg>
                <span className="text-[12px]">Filtrer</span>
                {hasActiveFilters && (
                  <span
                    data-filter-count
                    className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-500 text-white text-[10px] leading-none px-1"
                  >
                    {activeFiltersCount}
                  </span>
                )}
              </button>
            </div>
            {filtersOpen && filterPopoverMetrics &&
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
                  } = filterPopoverMetrics
                  const hasScale =
                    Math.abs(buttonScale.x - 1) > 0.001 ||
                    Math.abs(buttonScale.y - 1) > 0.001
                  return (
                    <>
                      <div
                        className="fixed inset-0 z-[110] bg-slate-900/15 supports-[backdrop-filter]:bg-slate-900/10 backdrop-blur-[9px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105"
                        onClick={() => setFiltersOpen(false)}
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
                          className={`${filterButtonClassName} w-full h-full justify-center`}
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
                          onClick={() => setFiltersOpen(false)}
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
                          >
                            <path d="M3 5h14M6 10h8M8 15h4" />
                          </svg>
                          <span>Filtrer</span>
                          {hasActiveFilters && (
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
                              {activeFiltersCount}
                            </span>
                          )}
                        </button>
                      </div>
                      <div
                        ref={filterPopoverRef}
                        className="pointer-events-auto fixed z-[120] w-[345px] origin-top transform -translate-x-1/2 scale-[0.94] rounded-3xl bg-white/75 p-5 text-slate-800 shadow-[0_32px_80px_-32px_rgba(15,23,42,0.55)] ring-1 ring-black/5 backdrop-blur-2xl flex flex-col items-stretch text-center gap-5"
                        style={{ left: popoverLeft, top: popoverTop }}
                      >
                        <div className="max-h-[368px] w-full space-y-5 overflow-y-auto pr-1.5">
                          <section className="space-y-2.5">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Catégorie</p>
                            {categoryOptions.length ? (
                              <div className="flex flex-wrap justify-center gap-3 rounded-[28px] border border-slate-200/80 bg-white/75 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
                                {categoryOptions.map((value) => {
                                  const active = filters.categories.includes(value)
                                  return (
                                    <button
                                      type="button"
                                      key={value}
                                      onClick={() => toggleListFilter('categories', value)}
                                      className={`${pillBaseClass} ${
                                        active
                                          ? 'border-blue-300/80 bg-gradient-to-br from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_10px_24px_-12px_rgba(59,130,246,0.55)]'
                                          : 'border-transparent bg-white/70 text-slate-600 hover:border-blue-200 hover:bg-blue-50/60 hover:text-blue-600 hover:shadow-[0_12px_26px_-18px_rgba(148,163,184,0.8)]'
                                      }`}
                                    >
                                      <span className="inline-flex items-center gap-2">
                                        <span className={`h-2.5 w-2.5 rounded-full ${productCategoryDotClass(value)}`} />
                                        <span className="truncate max-w-[140px]">{value}</span>
                                      </span>
                                    </button>
                                  )
                                })}
                              </div>
                            ) : (
                              <p className="mt-2 text-[12px] text-slate-400">Aucune catégorie enregistrée.</p>
                            )}
                          </section>

                          <section className="space-y-2.5">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">Fournisseur</p>
                            {supplierOptions.length ? (
                              <div className="rounded-[28px] border border-slate-200/80 bg-slate-50/80 px-3.5 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
                                <div className="grid max-h-[9rem] grid-cols-2 gap-2 overflow-y-auto pr-1">
                                  {supplierOptions.map((value) => {
                                    const active = filters.suppliers.includes(value)
                                    return (
                                      <button
                                        type="button"
                                        key={value}
                                        onClick={() => toggleListFilter('suppliers', value)}
                                        className={`${listButtonBaseClass} ${
                                          active
                                            ? 'border-blue-300/80 bg-gradient-to-r from-blue-50 via-blue-50 to-blue-100 text-blue-700 shadow-[0_16px_36px_-20px_rgba(59,130,246,0.65)]'
                                            : 'border-transparent text-slate-600 hover:border-slate-200/80 hover:bg-white/90 hover:shadow-[0_14px_28px_-24px_rgba(148,163,184,0.9)]'
                                        }`}
                                      >
                                        <span className="truncate text-center">{value}</span>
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
                              <p className="mt-2 text-[12px] text-slate-400">Aucun fournisseur enregistré.</p>
                            )}
                          </section>
                        </div>
                        <div className="rounded-2xl bg-white/70 px-5 py-2.5 text-[12px] text-slate-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] flex flex-col items-center gap-1.5">
                          <span>{hasActiveFilters ? `${activeFiltersCount} filtre${activeFiltersCount > 1 ? 's' : ''} actif${activeFiltersCount > 1 ? 's' : ''}` : 'Aucun filtre actif'}</span>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={clearFilters}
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
        <div className="relative flex-1 -mr-4 overflow-hidden">
          <section ref={sectionRef} className="relative h-full">
            <div
              ref={scrollRef}
              className="slim-scrollbar h-full overflow-y-auto pt-[19.1px] pr-4 pb-8"
              onScroll={handleScroll}
            >
              <div ref={gridRef} className="grid grid-cols-6 gap-x-[9.2px] gap-y-[19.1px] pr-[7.4px]">
                {displayItems.length ? (
                  displayItems.map((entry, idx) => {
                    const isPackEntry = !isProductsTab
                    const product = isPackEntry ? null : (entry as Product)
                    const pack = isPackEntry ? (entry as Pack) : null
                    const name = (isPackEntry ? pack?.name : product?.name) || '—'
                    const shopifyName = !isPackEntry ? (product?.shopify_name || '').trim() : ''
                    const rawAliasList = !isPackEntry ? product?.shopifyAliases ?? [] : []
                    const aliasTokens: string[] = []
                    if (shopifyName) aliasTokens.push(shopifyName)
                    if (Array.isArray(rawAliasList)) {
                      rawAliasList.forEach((alias) => {
                        const trimmed = (alias || '').trim()
                        if (!trimmed) return
                        const normalized = trimmed.toLowerCase()
                        if (aliasTokens.some((token) => token.toLowerCase() === normalized)) return
                        aliasTokens.push(trimmed)
                      })
                    }
                    const aliasPreview =
                      aliasTokens.length > 0
                        ? `${aliasTokens.slice(0, 2).join(' · ')}${aliasTokens.length > 2 ? ` (+${aliasTokens.length - 2})` : ''}`
                        : ''
                    const aliasTooltip = aliasTokens.length ? aliasTokens.join(', ') : ''
                    const image = isPackEntry ? pack?.image : product?.image
                    const price = isPackEntry ? pack?.price : product?.price
                    const priceClass = price != null ? 'text-[#0f4f92b3]' : 'text-slate-400'
                    const priceLabel = price != null ? `${formatFr(price, 2)} DH` : '—'
                    const hoverLabel = isPackEntry ? 'Modifier le pack' : 'Modifier le produit'

                    const onActivate = () => {
                      if (isPackEntry && pack) {
                        setEditingPack(pack)
                      } else if (!isPackEntry && product) {
                        setEditing(product)
                      }
                    }

                    const stockIndicator = !isPackEntry
                      ? computeProductStockIndicator(product)
                      : null

                    return (
                      <div
                        role="button"
                        tabIndex={0}
                        key={isPackEntry ? pack?.id ?? idx : product?.id ?? idx}
                        onClick={onActivate}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            onActivate()
                          }
                        }}
                        className="group relative text-left fade-in-up cursor-pointer outline-none"
                        style={{ animationDelay: `${Math.min(idx, 12) * 35}ms` }}
                        aria-label={`${hoverLabel} ${name}`}
                      >
                        <div
                          data-product-card-inner="true"
                          className="relative mx-auto flex h-full min-h-[136.2px] w-[92%] flex-col rounded-[14.7px] bg-white/50 border border-white/30 shadow-[0_11px_25.8px_-22.1px_rgba(15,23,42,0.55)] transition-all duration-200 overflow-hidden hover:-translate-y-[3.7px] hover:shadow-[0_14.7px_33.1px_-23.9px_rgba(15,23,42,0.6)]"
                        >
                          {!isPackEntry && (
                            <div className="absolute top-[8px] right-[8px] z-30">
                              <div
                                className={`w-[7.65px] h-[7.65px] rounded-full shadow-sm ring-2 ring-white/50 ${
                                  stockIndicator?.className ?? STOCK_INDICATOR_DEFAULT.className
                                }`}
                                title={stockIndicator?.title ?? STOCK_INDICATOR_DEFAULT.title}
                              />
                            </div>
                          )}
                          <div className="relative flex h-full flex-col transition duration-200">
                            <div className="flex-1 min-h-0 p-[1.38px]">
                              <div className="relative w-full pt-[100%] overflow-hidden rounded-[12.9px]">
                                {image ? (
                                  <img
                                    src={image}
                                    alt={name}
                                    className="absolute left-0 top-0 h-full w-full object-cover transition duration-200 group-hover:blur-sm"
                                  />
                                ) : (
                                  <div className="absolute inset-0 flex items-center justify-center bg-slate-200 text-slate-400 transition duration-200 group-hover:blur-sm">
                                    <svg
                                      viewBox="0 0 24 24"
                                      className="w-[22.1px] h-[22.1px]"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.1"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <rect x="3" y="5" width="18" height="14" rx="2" />
                                      <path d="M3 15l4-4 4 4 6-6 4 4" />
                                    </svg>
                                  </div>
                                )}
                                <div className="pointer-events-none absolute inset-0 z-10 opacity-0 bg-slate-900/0 transition duration-200 group-hover:bg-slate-900/30 group-hover:opacity-100" aria-hidden="true" />
                                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center opacity-0 transition duration-200 group-hover:opacity-100" aria-hidden="true">
                                  <div className="flex h-[24px] w-[24px] items-center justify-center rounded-full bg-slate-900/70 text-white shadow-sm">
                                    <svg viewBox="0 0 24 24" className="h-[12px] w-[12px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M5 16.5V21h4.5L19 11.5a2.8 2.8 0 00-4-4L5 16.5z" />
                                      <path d="M15 7l4 4" />
                                    </svg>
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="flex-none px-[4.6px] pb-[0.5px] pt-[5px]">
                              <div
                                className="text-[7.48px] text-center font-medium text-slate-800 leading-[1.15]"
                                title={name}
                              >
                                {name}
                              </div>
                              {!isPackEntry && aliasPreview ? (
                                <div
                                  className="mt-[1px] text-center text-[7px] text-slate-500 leading-[1.15] truncate px-1"
                                  title={aliasTooltip ? `Alias Shopify : ${aliasTooltip}` : undefined}
                                >
                                  {aliasPreview}
                                </div>
                              ) : null}
                              <div className="flex items-center justify-center gap-[2px] -mt-[2px]">
                                <button
                                  type="button"
                                  aria-label={isPackEntry ? 'Voir la composition du pack' : 'Voir les statistiques du produit'}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    // TODO: open dedicated view
                                  }}
                                  className="flex h-[28.7px] w-[28.7px] shrink-0 items-center justify-center text-slate-400 transition hover:-translate-y-[0.92px] hover:text-slate-600"
                                >
                                  <svg
                                    viewBox="0 0 20 20"
                                    className="h-[14.35px] w-[14.35px]"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.47"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    {isPackEntry ? <path d="M3 7h14M3 13h14M6 10h8" /> : <path d="M4 14v-3m4 3V6m4 8V9m4 5V4" />}
                                  </svg>
                                </button>
                                <div className="flex-1">
                                  <div className={`whitespace-nowrap text-center text-[8.69px] font-semibold ${priceClass}`}>
                                    {priceLabel}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  aria-label={isPackEntry ? 'Modifier le pack' : 'Afficher les détails du produit'}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    onActivate()
                                  }}
                                  className="flex h-[28.7px] w-[28.7px] shrink-0 items-center justify-center text-slate-400 transition hover:-translate-y-[0.92px] hover:text-slate-600"
                                >
                                  <svg
                                    viewBox="0 0 20 20"
                                    className="h-[14.35px] w-[14.35px]"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.47"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  >
                                    {isPackEntry ? (
                                      <g>
                                        <path d="M4 6h12l-1 8H5l-1-8Z" />
                                        <path d="M8 9h4" />
                                      </g>
                                    ) : (
                                      <g>
                                        <path d="M2.1 10c1.4-3 4.5-4.9 7.9-4.9s6.5 1.9 7.9 4.9c-1.4 3-4.5 4.9-7.9 4.9s-6.5-1.9-7.9-4.9Z" />
                                        <circle cx="10" cy="10" r="2.4" />
                                      </g>
                                    )}
                                  </svg>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })
                ) : emptyMessage ? (
                  <div className="col-span-6 flex h-full items-center justify-center rounded-[18px] border border-dashed border-white/40 bg-white/40 text-center text-[12px] text-slate-500 shadow-inner py-12">
                    <p className="max-w-[220px] text-[11px] text-slate-500/90">{emptyMessage}</p>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
          {scrollMetrics.canScroll ? (
            <div
              ref={trackRef}
              className="absolute inset-y-1 right-0 flex w-6 justify-end"
              style={{ right: `${scrollbarRightOffset}px` }}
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
        </div>
      </div>
      {editing && (
        <ProductFormWindow
          title="Modifier le produit"
          initial={editing as any}
          onCancel={() => setEditing(null)}
          onDelete={() => requestProductDelete(editing)}
          supplierOptions={supplierContacts}
          onSubmit={async (payload) => {
            const editingId = String((editing as any).id)
            const canUpdate = isUuid(editingId)
            try {
              if (canUpdate) {
                const data = await updateRemoteProduct(editingId, payload)
                if (!data) throw new Error('SUPABASE_NO_DATA')
                const fallback: Partial<Product> = { ...payload, id: editingId, stock: editing?.stock }
                const updated = mapRowToProduct(data, fallback, editingId)
                if (!updated.stock && editing?.stock) {
                  updated.stock = editing.stock
                }
                setProducts((prev) => prev.map((p) => (p.id === editingId ? updated : p)))
                setEditing(null)
                return
              }

              const inserted = await insertRemoteProduct(payload)
              if (!inserted) throw new Error('SUPABASE_INSERT_FAILED')
              const fallbackInserted: Partial<Product> = { ...payload, id: editingId, stock: editing?.stock ?? { total: 0, depots: {} } }
              const updatedFromInsert = mapRowToProduct(inserted, fallbackInserted, editingId)
              if (!updatedFromInsert.stock) updatedFromInsert.stock = editing?.stock ?? { total: 0, depots: {} }
              setProducts((prev) => prev.map((p) => (p.id === editingId ? updatedFromInsert : p)))
              setEditing(null)
              return
            } catch (err) {
              if (canUpdate && isRlsDenied(err)) {
                console.warn('Mise à jour Supabase bloquée par les politiques RLS. Vérifiez que la politique "anon_update_products" existe (voir supabase/bootstrap.sql).', err)
              } else {
                console.warn('Mise à jour Supabase échouée (aucune modification distante).', err)
              }
            }
            setEditing(null)
          }}
        />
      )}
      {editingPack && (
        <PackFormWindow
          title="Modifier le pack"
          products={products}
          initial={editingPack}
          onCancel={() => setEditingPack(null)}
          onDelete={() => requestPackDelete(editingPack)}
          onSubmit={async (payload) => {
            const editingId = String(editingPack.id)
            const canUpdate = isUuid(editingId)
            try {
              if (canUpdate) {
                const data = await updateRemotePack(editingId, payload)
                if (!data) throw new Error('SUPABASE_NO_DATA_PACK')
                const updated = mapRowToPack(data, { ...payload, id: editingId }, editingId)
                setPacks((prev) => prev.map((pk) => (pk.id === editingId ? updated : pk)))
                setEditingPack(null)
                return
              }

              const inserted = await insertRemotePack(payload)
              if (!inserted) throw new Error('SUPABASE_INSERT_FAILED_PACK')
              const updatedFromInsert = mapRowToPack(inserted, { ...payload }, editingId)
              setPacks((prev) => prev.map((pk) => (pk.id === editingId ? updatedFromInsert : pk)))
              setEditingPack(null)
              return
            } catch (err) {
              if (canUpdate && isRlsDenied(err)) {
                console.warn('Mise à jour Supabase des packs bloquée par les politiques RLS.', err)
              } else {
                console.warn('Mise à jour Supabase des packs échouée (aucune modification distante).', err)
              }
            }
            setEditingPack(null)
          }}
        />
      )}
      </MacWindow>
      <ConfirmDeleteDialog
        open={!!pendingProductDelete}
        title="Supprimer ce produit ?"
        message={
          pendingProductDelete
            ? `Supprimer « ${pendingProductDelete.name || 'Produit'} » retirera définitivement le produit du catalogue.`
            : ''
        }
        badgeLabel="Catalogue · Produits"
        cancelLabel="Annuler"
        confirmLabel="Supprimer"
        onCancel={() => {
          if (deletePending) return
          setPendingProductDelete(null)
        }}
        onConfirm={confirmProductDeletion}
        loading={deletePending}
      />
      <ConfirmDeleteDialog
        open={!!pendingPackDelete}
        title="Supprimer ce pack ?"
        message={
          pendingPackDelete
            ? `Supprimer « ${pendingPackDelete.name || 'Pack'} » retirera définitivement le pack du catalogue.`
            : ''
        }
        badgeLabel="Catalogue · Packs"
        cancelLabel="Annuler"
        confirmLabel="Supprimer"
        onCancel={() => {
          if (deletePending) return
          setPendingPackDelete(null)
        }}
        onConfirm={confirmPackDeletion}
        loading={deletePending}
      />
      <ConfirmDeleteDialog
        open={!!blockedProductDelete}
        title="Suppression impossible"
        message={
          blockedProductDelete
            ? (() => {
                const packNames = blockedProductDelete.packs.map((pk) => `« ${pk.name || 'Pack'} »`).join(', ')
                if (packNames) {
                  return `Ce produit est utilisé dans les packs suivants : ${packNames}. Retirez-le des packs avant de le supprimer.`
                }
                return 'Ce produit est utilisé dans un pack. Retirez-le du pack avant de le supprimer.'
              })()
            : ''
        }
        badgeLabel="Catalogue · Produits"
        cancelLabel="Fermer"
        onCancel={() => setBlockedProductDelete(null)}
        tone="info"
      />
    </>
  )
}



function NewProductButton({
  onCreate,
  supplierOptions,
}: {
  onCreate: (payload: ProductPayload) => Promise<void> | void
  supplierOptions: Option[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        aria-label="Nouveau produit"
        className="inline-flex items-center gap-1 h-7 px-3 rounded-2xl bg-[#0f4f92]/70 text-white shadow transition-colors hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:outline-none focus:ring-2 focus:ring-[#0f4f92]/25"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 4v12M4 10h12" />
        </svg>
        <span className="text-[12px]">Nouveau</span>
      </button>
      {open && (
        <ProductFormWindow
          title="Nouveau produit"
          onCancel={() => setOpen(false)}
          onSubmit={async (payload) => {
            await onCreate(payload)
            setOpen(false)
          }}
          supplierOptions={supplierOptions}
        />
      )}
    </>
  )
}

function NewPackButton({
  onCreate,
  products,
}: {
  onCreate: (payload: PackPayload) => Promise<void> | void
  products: Product[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        aria-label="Nouveau pack"
        className="inline-flex items-center gap-1 h-7 px-3 rounded-2xl bg-[#0f4f92]/70 text-white shadow transition-colors hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:outline-none focus:ring-2 focus:ring-[#0f4f92]/25"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 4v12M4 10h12" />
        </svg>
        <span className="text-[12px]">Nouveau</span>
      </button>
      {open && (
        <PackFormWindow
          title="Nouveau pack"
          products={products}
          onCancel={() => setOpen(false)}
          onSubmit={async (payload) => {
            await onCreate(payload)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

function PackFormWindow({ title, products, onCancel, onSubmit, initial, onDelete }: { title: string; products: Product[]; onCancel: () => void; onSubmit: (p: PackPayload) => void; initial?: Pack; onDelete?: () => void }) {
  const initialItems = initial?.items?.map((item) => ({ productId: String(item.productId), quantity: Math.max(1, Math.round(item.quantity ?? 1)) })) ?? []
  const [form, setForm] = useState<PackPayload>({
    name: initial?.name ?? '',
    shopify_name: initial?.shopify_name ?? '',
    price: initial?.price,
    image: initial?.image,
    items: initialItems,
  })
  useEffect(() => {
    if (initial) {
      setForm({
        name: initial.name ?? '',
        shopify_name: initial.shopify_name ?? '',
        price: initial.price,
        image: initial.image,
        items: initial.items?.map((item) => ({ productId: String(item.productId), quantity: Math.max(1, Math.round(item.quantity ?? 1)) })) ?? [],
      })
    }
  }, [initial])

  useEffect(() => {
    if (!initial && (!form.items || form.items.length === 0) && products.length) {
      setForm((prev) => ({
        ...prev,
        shopify_name: prev.shopify_name ?? '',
        items: [{ productId: String(products[0].id), quantity: 1 }],
      }))
    }
  }, [initial, products, form.items])

  const [errors, setErrors] = useState<{ name?: string; items?: string }>({})
  const [cropper, setCropper] = useState<CropState | null>(null)
  const imageInputId = useId()
  const inputBase = 'w-full h-9 rounded-full bg-white/90 border border-slate-200 px-3 text-[12px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const readOnlyInput = `${inputBase} bg-white/60 focus:ring-0 focus:border-slate-200 cursor-default text-slate-600`
  const labelBase = 'block text-[12px] font-medium text-slate-700 mb-1 pl-2'
  const sectionTitle = 'text-[13px] font-semibold text-slate-700 mb-3'

  const productOptions = useMemo(
    () =>
      products.map((product) => {
        const baseLabel = product.name || 'Sans nom'
        const tokens: string[] = []
        const pushToken = (value?: string | null) => {
          if (!value) return
          const trimmed = value.trim()
          if (!trimmed) return
          const normalized = trimmed.toLowerCase()
          if (tokens.some((token) => token.toLowerCase() === normalized)) return
          tokens.push(trimmed)
        }
        pushToken(product.shopify_name)
        if (Array.isArray(product.shopifyAliases)) {
          product.shopifyAliases.forEach((alias) => pushToken(alias))
        }
        const suffix = tokens.length
          ? ` · Shopify: ${tokens.slice(0, 2).join(' · ')}${tokens.length > 2 ? ` (+${tokens.length - 2})` : ''}`
          : ''
        return { value: String(product.id), label: `${baseLabel}${suffix}` }
      }),
    [products]
  )

  const productPriceMap = useMemo(() => {
    const entries = new Map<string, number>()
    for (const product of products) {
      const raw = typeof product.price === 'number' ? product.price : Number(product.price)
      if (Number.isFinite(raw)) {
        entries.set(String(product.id), raw)
      }
    }
    return entries
  }, [products])

  const normalPackPrice = useMemo(() => {
    const items = form.items ?? []
    if (!items.length) return 0
    return items.reduce((total, item) => {
      const unit = productPriceMap.get(String(item.productId)) ?? 0
      const qty = Math.max(1, Math.round(item.quantity ?? 1))
      return total + unit * qty
    }, 0)
  }, [form.items, productPriceMap])

  const packPrice = typeof form.price === 'number' && Number.isFinite(form.price) ? form.price : 0
  const discountPercent = normalPackPrice > 0 ? ((normalPackPrice - packPrice) / normalPackPrice) * 100 : 0

  const beginCrop = useCallback((src: string) => {
    if (!src) return
    const img = new Image()
    img.onload = () => {
      setCropper({
        src,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        zoom: 1,
        offset: { x: 0, y: 0 },
        box: CROP_VIEWPORT,
      })
    }
    img.onerror = () => {
      setForm((prev) => ({ ...prev, image: src }))
      setCropper(null)
    }
    img.src = src
  }, [])

  const handleCropConfirm = useCallback(async (state: CropState) => {
    const result = await exportCroppedImage(state)
    setForm((prev) => ({ ...prev, image: result }))
    setCropper(null)
  }, [])

  const cancelCrop = useCallback(() => setCropper(null), [])

  function validate() {
    const e: typeof errors = {}
    if (!form.name.trim()) e.name = 'Nom requis'
    const normalizedItems = (form.items ?? []).filter((item) => item.productId)
    if (!normalizedItems.length) e.items = 'Ajoutez au moins un produit au pack'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    const normalizedItems = (form.items ?? [])
      .filter((item) => item.productId)
      .map((item) => ({ productId: String(item.productId), quantity: Math.max(1, Math.round(item.quantity ?? 1)) }))
    onSubmit({
      name: form.name.trim(),
      shopify_name: form.shopify_name ? form.shopify_name.trim() : '',
      price: form.price,
      image: form.image,
      items: normalizedItems,
    })
  }

  function updateItem(index: number, next: Partial<PackItem>) {
    setForm((prev) => {
      const items = [...(prev.items ?? [])]
      const current = items[index] ?? { productId: '', quantity: 1 }
      items[index] = {
        productId: next.productId !== undefined ? String(next.productId) : current.productId,
        quantity: next.quantity !== undefined ? Math.max(1, Math.round(next.quantity)) : current.quantity,
      }
      return { ...prev, items }
    })
  }

  function removeItem(index: number) {
    setForm((prev) => {
      const items = [...(prev.items ?? [])]
      items.splice(index, 1)
      return { ...prev, items }
    })
  }

  function addItem() {
    setForm((prev) => ({
      ...prev,
      items: [...(prev.items ?? []), { productId: productOptions[0]?.value ?? '', quantity: 1 }],
    }))
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105" onClick={onCancel} />
      <MacWindow title={title} width={520} height={620} zIndex={1000} onClose={onCancel} centered draggable={false} showTitlebar={true} showMinimize={false} showMaximize={false} compactTitlebar={true}>
        <form onSubmit={submit} className="h-full text-slate-800 flex flex-col">
          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-3 space-y-1.5">
            <section className="mx-auto max-w-[480px] rounded-xl border border-white/30 bg-white/40 p-3.5 pb-2">
              <h3 className={sectionTitle}>Informations générales</h3>
              <div className="flex gap-5 items-start">
                <div className="w-[120px] self-stretch flex flex-col">
                  <label className={labelBase}>Photo</label>
                  <div className="w-full aspect-square rounded-lg bg-black/5 mb-1 overflow-hidden grid place-items-center">
                    {form.image ? (
                      <img src={form.image} alt="preview" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[11px] text-slate-500">Aucune image</span>
                    )}
                  </div>
                  <input
                    id={imageInputId}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      const reader = new FileReader()
                      reader.onload = () => {
                        const result = reader.result
                        if (typeof result === 'string') beginCrop(result)
                      }
                      reader.readAsDataURL(file)
                      e.target.value = ''
                    }}
                    className="sr-only"
                  />
                  <label htmlFor={imageInputId} className="mt-2 inline-grid place-items-center w-8 h-8 rounded-full bg-slate-800/85 text-white shadow hover:bg-slate-900/85 cursor-pointer mx-auto">
                    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 13v3h12v-3M10 3v10M6 7l4-4 4 4" />
                    </svg>
                  </label>
                  {form.image && (
                    <button
                      type="button"
                      onClick={() => form.image && beginCrop(form.image)}
                      className="mt-2 h-7 rounded-full border border-slate-200 bg-white/80 px-3 text-[11px] text-slate-600 hover:border-slate-300"
                    >
                      Recadrer
                    </button>
                  )}
                </div>
              <div className="flex-1 grid grid-cols-3 gap-3">
                <div className="col-span-3">
                  <label className={labelBase}>Nom du pack</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${inputBase} ${errors.name ? 'border-rose-400 focus:ring-rose-200' : ''}`} />
                  {errors.name && <p className="mt-1 text-[11px] text-rose-600">{errors.name}</p>}
                </div>
                <div className="col-span-3">
                  <label className={labelBase}>Nom du pack Shopify</label>
                  <input
                    value={form.shopify_name ?? ''}
                    onChange={(e) => setForm({ ...form, shopify_name: e.target.value })}
                    className={inputBase}
                    placeholder="Nom tel qu'il apparaît sur Shopify"
                  />
                </div>
                <div className="max-w-[180px]">
                  <label className={labelBase}>Prix du pack</label>
                  <NumberInput
                    value={form.price ?? 0}
                    onChange={(n) => setForm({ ...form, price: n })}
                      decimals={2}
                      className={inputBase}
                    />
                  </div>
                  <div className="max-w-[180px]">
                    <label className={labelBase}>Prix normal</label>
                    <input
                      value={formatFr(normalPackPrice, 2)}
                      readOnly
                      tabIndex={-1}
                      className={readOnlyInput}
                      aria-readonly="true"
                    />
                  </div>
                  <div className="max-w-[180px]">
                    <label className={labelBase}>Remise</label>
                    <input
                      value={`${formatFr(discountPercent, 1)} %`}
                      readOnly
                      tabIndex={-1}
                      className={readOnlyInput}
                      aria-readonly="true"
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="mx-auto max-w-[480px] rounded-xl border border-white/30 bg-white/40 p-3 pt-2 pb-2">
              <div className="flex items-center justify-between mb-3">
                <h3 className={sectionTitle}>Composition du pack</h3>
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 h-8 text-[11px] text-slate-600 hover:border-slate-300 disabled:opacity-60"
                  disabled={!productOptions.length}
                >
                  <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 4v12M4 10h12" />
                  </svg>
                  Ajouter un produit
                </button>
              </div>
              {!productOptions.length && (
                <p className="mb-3 text-[11px] text-amber-600">Ajoutez d'abord des produits au catalogue pour composer un pack.</p>
              )}
              <div className="space-y-3">
                {(form.items ?? []).map((item, index) => (
                  <div key={`${item.productId}-${index}`} className="grid grid-cols-[minmax(0,1fr)_86px_40px] gap-3 items-center">
                    <div className="max-w-[240px]">
                      <label className="text-[11px] text-slate-600 mb-1 block pl-2">Produit</label>
                      <Select
                        value={item.productId}
                        onChange={(value) => updateItem(index, { productId: value })}
                        options={productOptions}
                        placeholder="Sélectionner"
                      />
                    </div>
                    <div className="max-w-[86px]">
                      <label className="text-[11px] text-slate-600 mb-1 block text-center">Quantité</label>
                      <NumberInput
                        value={item.quantity ?? 1}
                        onChange={(value) => updateItem(index, { quantity: value })}
                        decimals={0}
                        min={1}
                        className={`${inputBase} text-center`}
                      />
                    </div>
                    <button
                      type="button"
                      aria-label="Retirer le produit du pack"
                      onClick={() => removeItem(index)}
                      className="mt-6 flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:border-rose-300 hover:text-rose-500"
                      disabled={(form.items ?? []).length <= 1}
                    >
                      <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 10h10" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
              {errors.items && <p className="mt-3 text-[11px] text-rose-600">{errors.items}</p>}
            </section>
          </div>
          <div className="flex-none px-5 py-3 border-t border-black/10 bg-white/40 backdrop-blur-sm rounded-b-2xl flex justify-end">
            <div className="flex items-center gap-2">
              {onDelete && (
                <button type="button" onClick={onDelete} className="h-8 px-3 rounded-full bg-slate-200 text-slate-800 text-[12px] hover:bg-slate-300">Supprimer</button>
              )}
              <button type="button" onClick={onCancel} className="h-8 px-4 rounded-full bg-rose-500/90 text-white text-[12px] shadow-sm hover:bg-rose-600/90 focus:outline-none focus:ring-2 focus:ring-rose-200">Annuler</button>
              <button type="submit" className="h-8 px-4 rounded-full bg-emerald-500/90 text-white text-[12px] shadow-sm hover:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-200">Enregistrer</button>
            </div>
          </div>
        </form>
      </MacWindow>
      {cropper && (
        <ImageCropperDialog
          crop={cropper}
          onUpdate={(updater) => setCropper((prev) => (prev ? updater(prev) : prev))}
          onCancel={cancelCrop}
          onConfirm={handleCropConfirm}
        />
      )}
    </>,
    document.body
  )
}

function ProductFormWindow({ title, onCancel, onSubmit, initial, onDelete, supplierOptions }: { title: string; onCancel: () => void; onSubmit: (p: ProductPayload) => void; initial?: any; onDelete?: () => void; supplierOptions: Option[] }) {
  const [form, setForm] = useState<ProductPayload>({
    name: '',
    shopify_name: '',
    shopifyAliases: [],
    barcode: '',
    category: 'Soins visage',
    supplier: '',
    image: undefined,
    alerts: { sabaya: 0, charifa: 0, consignations: 0, shopifyCasa: 0, shopifyTetouan: 0 },
    price: undefined,
  })
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('')
  const [legacySupplierLabel, setLegacySupplierLabel] = useState<string>('')

  useEffect(() => {
    if (initial) {
      setForm({
        name: initial.name ?? '',
        shopify_name: initial.shopify_name ?? '',
        shopifyAliases: normalizeAliasList(initial.shopifyAliases ?? (initial as any)?.product_shopify_aliases ?? []),
        barcode: initial.barcode ?? '',
        category: initial.category ?? 'Soins visage',
        supplier: initial.supplier ?? '',
        image: initial.image,
        alerts: {
          sabaya: 0,
          charifa: 0,
          consignations: 0,
          shopifyCasa: 0,
          shopifyTetouan: 0,
          ...(initial.alerts || initial.stock_alerts || {}),
        } as any,
        price: initial.price,
      })
      setLegacySupplierLabel(initial.supplier ?? '')
      setSelectedSupplierId('')
    } else {
      setForm({
        name: '',
        shopify_name: '',
        shopifyAliases: [],
        barcode: '',
        category: 'Soins visage',
        supplier: '',
        image: undefined,
        alerts: { sabaya: 0, charifa: 0, consignations: 0, shopifyCasa: 0, shopifyTetouan: 0 },
        price: undefined,
      })
      setLegacySupplierLabel('')
      setSelectedSupplierId('')
    }
  }, [initial])

  useEffect(() => {
    if (!initial?.supplier) return
    if (!supplierOptions.length) return
    if (selectedSupplierId) return
    const label = String(initial.supplier ?? '').trim()
    if (!label) return
    const normalized = label.toLowerCase()
    const match =
      supplierOptions.find((opt) => opt.label.trim().toLowerCase() === normalized) ??
      supplierOptions.find((opt) => opt.value === label)
    if (match) {
      setSelectedSupplierId(match.value)
      setForm((prev) => ({ ...prev, supplier: match.label }))
      setLegacySupplierLabel('')
    } else {
      setForm((prev) => ({ ...prev, supplier: '' }))
      setLegacySupplierLabel(label)
    }
  }, [initial, supplierOptions, selectedSupplierId])

  useEffect(() => {
    const label = String(form.supplier ?? '').trim()
    if (!label) {
      if (selectedSupplierId) setSelectedSupplierId('')
      return
    }
    const normalized = label.toLowerCase()
    const match =
      supplierOptions.find((opt) => opt.label.trim().toLowerCase() === normalized) ??
      supplierOptions.find((opt) => opt.value === selectedSupplierId)
    if (match && match.value !== selectedSupplierId) {
      setSelectedSupplierId(match.value)
    }
  }, [form.supplier, supplierOptions, selectedSupplierId])
  const [aliasDraft, setAliasDraft] = useState('')
  useEffect(() => {
    setAliasDraft('')
  }, [initial])
  const [errors, setErrors] = useState<{ name?: string; supplier?: string }>({})
  const [cropper, setCropper] = useState<CropState | null>(null)
  const imageInputId = useId()
  const inputBase = 'w-full h-9 rounded-full bg-white/90 border border-slate-200 px-3 text-[12px] placeholder-slate-400 outline-none focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300'
  const labelBase = 'block text-[12px] font-medium text-slate-700 mb-1 pl-2'
  const sectionTitle = 'text-[13px] font-semibold text-slate-700 mb-3'
  const beginCrop = useCallback((src: string) => {
    if (!src) return
    const img = new Image()
    img.onload = () => {
      setCropper({
        src,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        zoom: 1,
        offset: { x: 0, y: 0 },
        box: CROP_VIEWPORT,
      })
    }
    img.onerror = () => {
      // Fallback: si l'image ne peut pas être lue, on l'utilise comme telle.
      setForm((prev) => ({ ...prev, image: src }))
      setCropper(null)
    }
    img.src = src
  }, [setForm])

  const handleCropConfirm = useCallback(async (state: CropState) => {
    const result = await exportCroppedImage(state)
    setForm((prev) => ({ ...prev, image: result }))
    setCropper(null)
  }, [setForm])

  const cancelCrop = useCallback(() => setCropper(null), [])

  const supplierSelectOptions = useMemo<Option[]>(() => supplierOptions, [supplierOptions])

  const handleSupplierSelect = useCallback(
    (value: string) => {
      const option =
        supplierOptions.find((opt) => opt.value === value) ?? (value ? { value, label: value } : undefined)
      setSelectedSupplierId(value)
      setLegacySupplierLabel('')
      setForm((prev) => ({ ...prev, supplier: option?.label ?? '' }))
    },
    [supplierOptions]
  )

  const aliasList = Array.isArray(form.shopifyAliases) ? form.shopifyAliases : []

  const appendAliases = useCallback((values: string[]) => {
    if (!values.length) return
    setForm((prev) => {
      const current = Array.isArray(prev.shopifyAliases) ? prev.shopifyAliases : []
      const next = normalizeAliasList([...current, ...values])
      if (next.length === current.length && current.every((alias, index) => alias === next[index])) {
        return prev
      }
      return { ...prev, shopifyAliases: next }
    })
  }, [])

  const addAliasFromDraft = useCallback(() => {
    const draft = aliasDraft.trim()
    if (!draft) return
    const entries = draft
      .split(/[,;\n]/)
      .map((entry) => entry.trim())
      .filter(Boolean)
    if (!entries.length) return
    appendAliases(entries)
    setAliasDraft('')
  }, [aliasDraft, appendAliases])

  const removeAlias = useCallback((aliasToRemove: string) => {
    const target = aliasToRemove.trim().toLowerCase()
    if (!target) return
    setForm((prev) => {
      const current = Array.isArray(prev.shopifyAliases) ? prev.shopifyAliases : []
      const next = current.filter((alias) => alias.trim().toLowerCase() !== target)
      if (next.length === current.length) return prev
      return { ...prev, shopifyAliases: next }
    })
  }, [])

  function validate() {
    const e: typeof errors = {}
    if (!form.name.trim()) e.name = 'Nom requis'
    if (!form.supplier?.trim()) e.supplier = 'Fournisseur requis'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!validate()) return
    onSubmit({
      ...form,
      name: form.name.trim(),
      shopify_name: form.shopify_name ? form.shopify_name.trim() : '',
      shopifyAliases: normalizeAliasList(form.shopifyAliases),
    })
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-[999] bg-transparent supports-[backdrop-filter]:bg-transparent backdrop-blur-[6px] backdrop-saturate-125 backdrop-contrast-90 backdrop-brightness-105" onClick={onCancel} />
      <MacWindow title={title} width={650} height={600} zIndex={1000} onClose={onCancel} centered draggable={false} showTitlebar={true} showMinimize={false} showMaximize={false} compactTitlebar={true}>
        <form onSubmit={submit} className="h-full text-slate-800 flex flex-col">
          {/* Scrollable content area */}
          <div className="flex-1 overflow-y-auto px-5 pt-3 pb-3 space-y-4">
            {/* Section: Informations générales */}
            <section className="rounded-xl border border-white/30 bg-white/40 p-4">
              <h3 className={sectionTitle}>Informations générales</h3>
              <div className="flex gap-6 items-start">
                <div className="w-[140px] self-stretch flex flex-col">
                  <label className={labelBase}>Photo</label>
                  <div className="w-full aspect-square rounded-lg bg-black/5 mb-1 overflow-hidden grid place-items-center">
                    {form.image ? (
                      <img src={form.image} alt="preview" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[11px] text-slate-500">Aucune image</span>
                    )}
                  </div>
                  <input
                    id={imageInputId}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      const reader = new FileReader()
                      reader.onload = () => {
                        const result = reader.result
                        if (typeof result === 'string') {
                          beginCrop(result)
                        }
                      }
                      reader.readAsDataURL(file)
                      e.target.value = ''
                    }}
                    className="sr-only"
                  />
                  <label htmlFor={imageInputId} className="mt-2 inline-grid place-items-center w-8 h-8 rounded-full bg-slate-800/85 text-white shadow hover:bg-slate-900/85 cursor-pointer mx-auto">
                    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 13v3h12v-3M10 3v10M6 7l4-4 4 4" />
                    </svg>
                  </label>
                  {form.image && (
                    <button
                      type="button"
                      onClick={() => beginCrop(form.image!)}
                      className="mt-2 h-7 rounded-full border border-slate-200 bg-white/80 px-3 text-[11px] text-slate-600 hover:border-slate-300"
                    >
                      Recadrer
                    </button>
                  )}
                </div>
                <div className="flex-1 grid grid-cols-2 gap-4">
                  <div className="col-span-2">
                    <label className={labelBase}>Nom</label>
                    <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${inputBase} ${errors.name ? 'border-rose-400 focus:ring-rose-200' : ''}`} />
                    {errors.name && <p className="mt-1 text-[11px] text-rose-600">{errors.name}</p>}
                  </div>
                  <div className="col-span-2">
                    <label className={labelBase}>Nom Shopify</label>
                    <input
                      value={form.shopify_name ?? ''}
                      onChange={(e) => setForm({ ...form, shopify_name: e.target.value })}
                      className={inputBase}
                      placeholder="Nom tel qu'il apparaît sur Shopify"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className={labelBase}>Alias Shopify supplémentaires</label>
                    <div className="rounded-2xl border border-slate-200 bg-white/70 px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        {aliasList.length ? (
                          aliasList.map((alias) => (
                            <span
                              key={alias}
                              className="inline-flex items-center gap-2 rounded-full bg-slate-100/90 px-2.5 py-1 text-[11px] text-slate-700"
                            >
                              <span className="truncate max-w-[140px]">{alias}</span>
                              <button
                                type="button"
                                onClick={() => removeAlias(alias)}
                                className="text-slate-400 transition hover:text-rose-500"
                                aria-label={`Supprimer l'alias ${alias}`}
                              >
                                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M6 6l8 8M14 6l-8 8" />
                                </svg>
                              </button>
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400">Aucun alias ajouté pour l'instant.</span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          value={aliasDraft}
                          onChange={(e) => setAliasDraft(e.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ',') {
                              event.preventDefault()
                              addAliasFromDraft()
                            }
                          }}
                          className="flex-1 min-w-[160px] rounded-full border border-slate-200 bg-white/95 px-3 text-[12px] outline-none h-9 placeholder-slate-400 focus:ring-2 focus:ring-slate-300/80 focus:border-slate-300"
                          placeholder={aliasList.length ? 'Ajouter un alias' : 'Ex : Savon noir Marrakech'}
                        />
                        <button
                          type="button"
                          onClick={addAliasFromDraft}
                          disabled={!aliasDraft.trim()}
                          className="h-9 px-4 rounded-full bg-slate-900/80 text-white text-[11px] font-medium shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Ajouter
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Ces alias servent à retrouver le produit pendant la synchronisation Shopify (ex : variantes, noms raccourcis).
                    </p>
                  </div>
                  <div>
                    <label className={labelBase}>Prix de vente TTC</label>
                    <NumberInput
                      value={form.price ?? 0}
                      onChange={(n) => setForm({ ...form, price: n })}
                      decimals={2}
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className={labelBase}>Code barre</label>
                    <input value={form.barcode ?? ''} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className={inputBase} />
                  </div>
                  <div>
                    <label className={labelBase}>Catégorie</label>
                    <Select value={form.category} onChange={(v) => setForm({ ...form, category: v })} options={cosmeticCategories} />
                  </div>
                  <div>
                    <label className={labelBase}>Fournisseur</label>
                    <Select
                      value={selectedSupplierId}
                      onChange={handleSupplierSelect}
                      options={supplierSelectOptions}
                      placeholder={supplierOptions.length ? 'Choisir un fournisseur…' : 'Aucun fournisseur disponible'}
                      className={errors.supplier ? 'border-rose-400 focus:ring-rose-200' : ''}
                      disabled={!supplierOptions.length}
                    />
                    {!supplierOptions.length ? (
                      <p className="mt-1 text-[11px] text-amber-600">
                        Aucun contact « Fournisseurs » trouvé. Ajoutez-en depuis la fenêtre Contacts.
                      </p>
                    ) : null}
                    {legacySupplierLabel && !selectedSupplierId && supplierOptions.length ? (
                      <p className="mt-1 text-[11px] text-amber-600">
                        Ancien fournisseur : « {legacySupplierLabel} ». Sélectionnez un contact fournisseur pour continuer.
                      </p>
                    ) : null}
                    {errors.supplier && <p className="mt-1 text-[11px] text-rose-600">{errors.supplier}</p>}
                  </div>
                </div>
              </div>
            </section>

            {/* Section: Alertes de stock */}
            <section className="rounded-xl border border-white/30 bg-white/40 p-4">
              <h3 className={sectionTitle}>Alertes de stock</h3>
              <div className="grid grid-cols-5 gap-3">
                {([
                  ['Sabaya', 'sabaya'],
                  ['Charifa Beauty', 'charifa'],
                  ['Consignations', 'consignations'],
                  ['Shopify Casa', 'shopifyCasa'],
                  ['Shopify Tétouan', 'shopifyTetouan'],
                ] as const).map(([label, key]) => (
                  <div key={key} className="flex flex-col">
                    <label className="text-[11px] text-slate-700 mb-1 pl-2">{label}</label>
                    <input
                      type="number"
                      min={0}
                      value={((form as any).alerts?.[key] ?? 0)}
                      onChange={(e) => setForm({ ...form, alerts: { ...((form as any).alerts || {}), [key]: Number(e.target.value || 0) } as any })}
                      className="w-full h-8 rounded-full bg-white/90 border border-slate-200 px-2 text-[12px] outline-none focus:ring-2 focus:ring-slate-300/80"
                    />
                  </div>
                ))}
              </div>
            </section>

            {/* Section: Prix supprimée — le TTC est dans Informations générales */}
          </div>
          {/* Sticky footer actions */}
          <div className="flex-none px-5 py-3 border-t border-black/10 bg-white/40 backdrop-blur-sm rounded-b-2xl flex justify-end">
            <div className="flex items-center gap-2">
              {onDelete && (
                <button type="button" onClick={onDelete} className="h-8 px-3 rounded-full bg-slate-200 text-slate-800 text-[12px] hover:bg-slate-300">Supprimer</button>
              )}
              <button type="button" onClick={onCancel} className="h-8 px-4 rounded-full bg-rose-500/90 text-white text-[12px] shadow-sm hover:bg-rose-600/90 focus:outline-none focus:ring-2 focus:ring-rose-200">Annuler</button>
              <button type="submit" className="h-8 px-4 rounded-full bg-emerald-500/90 text-white text-[12px] shadow-sm hover:bg-emerald-600/90 focus:outline-none focus:ring-2 focus:ring-emerald-200">Enregistrer</button>
            </div>
          </div>
        </form>
      </MacWindow>
      {cropper && (
        <ImageCropperDialog
          crop={cropper}
          onUpdate={(updater) => setCropper((prev) => (prev ? updater(prev) : prev))}
          onCancel={cancelCrop}
          onConfirm={handleCropConfirm}
        />
      )}
    </>,
    document.body
  )
}

type CropperDialogProps = {
  crop: CropState
  onUpdate: (updater: (prev: CropState) => CropState) => void
  onCancel: () => void
  onConfirm: (state: CropState) => Promise<void> | void
}

function ImageCropperDialog({ crop, onUpdate, onCancel, onConfirm }: CropperDialogProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null)
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const metrics = computeDisplayMetrics(crop)
  const zoomLabel = `${Math.round(crop.zoom * 100)}%`

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const node = containerRef.current
    if (!node) return
    node.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      baseX: crop.offset.x,
      baseY: crop.offset.y,
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = containerRef.current
    if (!node || !node.hasPointerCapture(event.pointerId) || !dragRef.current) return
    event.preventDefault()
    const { baseX, baseY, startX, startY } = dragRef.current
    const deltaX = event.clientX - startX
    const deltaY = event.clientY - startY
    onUpdate((prev) => ({
      ...prev,
      offset: clampOffset(prev, { x: baseX + deltaX, y: baseY + deltaY }),
    }))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = containerRef.current
    if (!node || !node.hasPointerCapture(event.pointerId)) return
    node.releasePointerCapture(event.pointerId)
    dragRef.current = null
  }

  const handleZoomChange = (value: number) => {
    onUpdate((prev) => {
      const nextZoom = value
      return {
        ...prev,
        zoom: nextZoom,
        offset: clampOffset(prev, prev.offset, nextZoom),
      }
    })
  }

  const handleReset = () => {
    onUpdate((prev) => ({
      ...prev,
      zoom: 1,
      offset: { x: 0, y: 0 },
    }))
  }

  const applyCrop = async () => {
    setApplying(true)
    try {
      await onConfirm(crop)
    } finally {
      setApplying(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4">
      <div className="w-full max-w-[420px] rounded-3xl border border-white/60 bg-white/95 shadow-2xl p-6 flex flex-col gap-5">
        <div>
          <h4 className="text-[14px] font-semibold text-slate-800">Recadrer la photo</h4>
          <p className="text-[11px] text-slate-500 mt-1">Glissez l'image pour ajuster le cadrage, puis utilisez le zoom pour affiner.</p>
        </div>
        <div
          ref={containerRef}
          className="relative mx-auto rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden touch-pan-y"
          style={{ width: crop.box, height: crop.box, cursor: 'grab' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <img
            src={crop.src}
            alt="Prévisualisation"
            className="absolute top-1/2 left-1/2 select-none"
            draggable={false}
            style={{
              width: `${metrics.width}px`,
              height: `${metrics.height}px`,
              transform: `translate(calc(-50% + ${crop.offset.x}px), calc(-50% + ${crop.offset.y}px))`,
            }}
          />
          <div className="absolute inset-0 pointer-events-none border border-white/80 shadow-inner rounded-2xl"></div>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            className="flex-1 accent-blue-500"
          />
          <span className="text-[11px] font-medium text-slate-600 w-[48px] text-right">{zoomLabel}</span>
        </div>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleReset}
            className="text-[11px] text-slate-500 hover:text-slate-700"
          >
            Réinitialiser
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-8 rounded-full border border-slate-200 px-3 text-[12px] text-slate-600 hover:border-slate-300"
              disabled={applying}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={applyCrop}
              className="h-8 rounded-full bg-blue-500 px-4 text-[12px] font-medium text-white shadow hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed"
              disabled={applying}
            >
              {applying ? 'Enregistrement…' : 'Valider'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

function computeDisplayMetrics(state: CropState, zoom = state.zoom) {
  const baseScale = state.box / Math.min(state.naturalWidth, state.naturalHeight)
  const scale = baseScale * zoom
  const width = state.naturalWidth * scale
  const height = state.naturalHeight * scale
  const maxOffsetX = Math.max(0, (width - state.box) / 2)
  const maxOffsetY = Math.max(0, (height - state.box) / 2)
  return { baseScale, scale, width, height, maxOffsetX, maxOffsetY }
}

function clampOffset(state: CropState, offset: { x: number; y: number }, zoom = state.zoom) {
  const { maxOffsetX, maxOffsetY } = computeDisplayMetrics(state, zoom)
  return {
    x: Math.max(-maxOffsetX, Math.min(maxOffsetX, offset.x)),
    y: Math.max(-maxOffsetY, Math.min(maxOffsetY, offset.y)),
  }
}

function exportCroppedImage(state: CropState, outputSize = 512): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = outputSize
      canvas.height = outputSize
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(state.src)
        return
      }
      const { scale, width, height } = computeDisplayMetrics(state)
      const left = (state.box - width) / 2 + state.offset.x
      const top = (state.box - height) / 2 + state.offset.y
      const sx = Math.max(0, (-left) / scale)
      const sy = Math.max(0, (-top) / scale)
      const sSize = state.box / scale
      const maxSx = img.naturalWidth - sSize
      const maxSy = img.naturalHeight - sSize
      const clampedSx = Math.max(0, Math.min(sx, maxSx))
      const clampedSy = Math.max(0, Math.min(sy, maxSy))
      ctx.drawImage(img, clampedSx, clampedSy, sSize, sSize, 0, 0, outputSize, outputSize)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => resolve(state.src)
    img.src = state.src
  })
}

const cosmeticCategories = [
  'Soins visage', 'Nettoyants', 'Démaquillants', 'Toniques', 'Sérums', 'Hydratants', 'Anti-âge', 'Anti-acné', 'Masques', 'Gommages',
  'Solaire', 'Après-soleil', 'Soins lèvres', 'Contour des yeux',
  'Soins cheveux', 'Shampooings', 'Après-shampooings', 'Masques capillaires', 'Coiffants', 'Huiles capillaires',
  'Soins corps', 'Hydratants corps', 'Gommages corps', 'Huiles corporelles', 'Mains & ongles',
  'Maquillage teint', 'Maquillage yeux', 'Maquillage lèvres', 'Ongles',
  'Parfums', 'Hygiène', 'Bébés', 'Hommes', 'Bio/Naturel', 'Accessoires', 'Coffrets'
]
