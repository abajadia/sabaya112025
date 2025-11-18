import { useEffect, useMemo, useState } from 'react'
import type { Product, DepotId, PackItem } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type Props = {
  depotId: DepotId
  onAddToCart: (product: Product, quantity: number) => void
  searchTerm: string
  refreshKey?: number
}

export function ProductList({ depotId, onAddToCart, searchTerm, refreshKey = 0 }: Props) {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [quantities, setQuantities] = useState<Record<string, number>>({})

  useEffect(() => {
    let cancelled = false

    const sanitizePackItems = (input: unknown): PackItem[] => {
      if (!input) return []
      const arr = Array.isArray(input) ? input : []
      const result: PackItem[] = []

      for (const raw of arr) {
        if (!raw || typeof raw !== 'object') continue
        const candidate = raw as Record<string, unknown>
        const productId =
          typeof candidate.productId === 'string'
            ? candidate.productId
            : typeof candidate.product_id === 'string'
              ? candidate.product_id
              : typeof candidate.id === 'string'
                ? candidate.id
                : typeof candidate.product === 'string'
                  ? candidate.product
                  : undefined

        if (!productId) continue

        const parsedQuantity = Number(candidate.quantity ?? 1)
        const quantity =
          Number.isFinite(parsedQuantity) && parsedQuantity > 0 ? Math.max(1, Math.round(parsedQuantity)) : 1

        result.push({ productId, quantity })
      }

      return result
    }

    const computePackStock = (items: PackItem[], stockById: Map<string, any>) => {
      if (!items.length) {
        return { total: 0, depots: {} as Record<string, number> }
      }

      const totalAvailable = items.reduce((min, item) => {
        const stockRecord = stockById.get(item.productId)
        if (!stockRecord) return 0
        const totalQty = Number(stockRecord.total_quantity ?? 0)
        if (!(item.quantity > 0)) return min
        const possible = Math.floor(totalQty / item.quantity)
        if (!Number.isFinite(possible)) return Math.min(min, 0)
        return Math.min(min, Math.max(0, possible))
      }, Number.POSITIVE_INFINITY)

      const depotTotals: Record<string, number> = {}
      const depotIds = new Set<string>()
      items.forEach((item) => {
        const stockRecord = stockById.get(item.productId)
        if (stockRecord?.depot_quantities && typeof stockRecord.depot_quantities === 'object') {
          Object.keys(stockRecord.depot_quantities).forEach((id) => depotIds.add(id))
        }
      })
      // Ensure current depot is evaluated even if absent from stock data
      depotIds.add(depotId)

      depotIds.forEach((id) => {
        let minAvailable = Number.POSITIVE_INFINITY
        items.forEach((item) => {
          if (minAvailable === 0) return
          const stockRecord = stockById.get(item.productId)
          if (!stockRecord) {
            minAvailable = 0
            return
          }
          const rawDepotQty = (() => {
            const value = stockRecord.depot_quantities?.[id]
            if (typeof value === 'number') return value
            if (typeof value === 'string') {
              const parsed = Number(value)
              return Number.isFinite(parsed) ? parsed : 0
            }
            return 0
          })()
          const quantity = item.quantity > 0 ? item.quantity : 1
          const possible = quantity > 0 ? Math.floor(rawDepotQty / quantity) : 0
          if (!Number.isFinite(possible)) {
            minAvailable = 0
          } else {
            minAvailable = Math.min(minAvailable, Math.max(0, possible))
          }
        })
        depotTotals[id] = minAvailable === Number.POSITIVE_INFINITY ? 0 : Math.max(0, minAvailable)
      })

      const normalizedTotal =
        totalAvailable === Number.POSITIVE_INFINITY ? 0 : Math.max(0, totalAvailable)

      return { total: normalizedTotal, depots: depotTotals }
    }

    async function fetchProductsAndPacks() {
      setLoading(true)
      try {
        const poolPromise =
          depotId === 'consignations'
            ? supabase.from('consignment_pool_stock').select('product_id, available_quantity')
            : Promise.resolve<{ data: { product_id: string; available_quantity: number }[] | null; error: null }>({
                data: null,
                error: null,
              })

        const [productsResult, stockResult, packsResult, poolResult] = await Promise.all([
        supabase.from('products').select('*').order('name'),
        supabase.from('inventory_stock').select('*'),
        supabase.from('packs').select('*').order('name'),
        poolPromise,
      ])

      if (productsResult.error) throw productsResult.error
      if (stockResult.error) throw stockResult.error
      if (packsResult.error) {
        console.warn('Error fetching packs for POS:', packsResult.error)
      }
      if (poolResult && 'error' in poolResult && poolResult.error) {
        console.warn('Error fetching consignment pool stock:', poolResult.error)
      }

      const stockRows = stockResult.data ?? []
      const stockByProductId = new Map<string, any>()
      stockRows.forEach((row: any) => {
        if (row?.product_id) {
          stockByProductId.set(row.product_id, row)
        }
      })

      const consignmentPoolMap = new Map<string, number>()
      if (poolResult && 'data' in poolResult && Array.isArray(poolResult.data)) {
        poolResult.data.forEach((row) => {
          if (row?.product_id) {
            const qty = Number(row.available_quantity ?? 0)
            consignmentPoolMap.set(row.product_id, Number.isFinite(qty) ? Math.max(0, qty) : 0)
          }
        })
      }

      const baseProducts: Product[] = (productsResult.data ?? []).map((product: any) => {
        const stockRecord = product?.id ? stockByProductId.get(product.id) : null
        const poolAvailable = consignmentPoolMap.get(product.id)
        const depotQuantities = stockRecord?.depot_quantities ?? {}
        const enhancedDepots =
          typeof poolAvailable === 'number' && depotId === 'consignations'
            ? { ...depotQuantities, consignations: poolAvailable }
            : depotQuantities
        const enhancedTotal =
          typeof poolAvailable === 'number' && depotId === 'consignations'
            ? poolAvailable
            : Number(stockRecord?.total_quantity ?? 0)
        return {
          ...product,
          alerts: product.alerts ?? product.stock_alerts ?? undefined,
          stock: stockRecord
            ? {
                total: enhancedTotal,
                depots: enhancedDepots,
              }
            : typeof poolAvailable === 'number' && depotId === 'consignations'
            ? {
                total: poolAvailable,
                depots: { consignations: poolAvailable },
              }
            : undefined,
        }
      })

      const packProducts: Product[] = (packsResult.data ?? [])
        .map((pack: any) => {
          const packId = typeof pack?.id === 'string' ? pack.id : null
          if (!packId) return null
          const items = sanitizePackItems(pack?.items)
          const stock = computePackStock(items, stockByProductId)
          return {
            id: packId,
            name: pack.name ?? 'Pack',
            price: Number(pack.price ?? 0) || 0,
            image: typeof pack.image === 'string' ? pack.image : undefined,
            category: 'Pack',
            alerts: {},
            stock,
            isPack: true,
            packItems: items,
          } satisfies Product
        })
        .filter(Boolean) as Product[]

        const combined = [...baseProducts, ...packProducts]

        if (cancelled) return

        setProducts(combined)

        const defaultQty: Record<string, number> = {}
        combined.forEach((entry) => {
          if (entry?.id) {
            defaultQty[entry.id] = 1
          }
        })
        setQuantities(defaultQty)
      } catch (error) {
        console.error('Error fetching products for POS:', error)
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    fetchProductsAndPacks()

    return () => {
      cancelled = true
    }
  }, [depotId, refreshKey])

  const parseMaybeNumber = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string') {
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  const getProductStock = (product: Product): number => {
    return product.stock?.depots?.[depotId] ?? 0
  }

  const getAlertThreshold = (product: Product): number => {
    const depotAlert = parseMaybeNumber(product.alerts?.[depotId])
    if (depotAlert !== null) return Math.max(0, depotAlert)
    return 0
  }

  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()

    return products
      .filter((product) => {
        if (!term) return true
        return (
          product.name.toLowerCase().includes(term) ||
          product.barcode?.toLowerCase().includes(term) ||
          product.category?.toLowerCase().includes(term)
        )
      })
      .sort((a, b) => getProductStock(b) - getProductStock(a))
  }, [products, searchTerm])

  function adjustQty(productId: string, delta: number) {
    setQuantities((prev) => {
      const current = prev[productId] ?? 1
      return { ...prev, [productId]: Math.max(1, current + delta) }
    })
  }

  function handleAddToCart(product: Product) {
    const qty = quantities[product.id] ?? 1
    onAddToCart(product, qty)
    setQuantities((prev) => ({ ...prev, [product.id]: 1 }))
  }

  const getStockIndicator = (product: Product) => {
    const stock = getProductStock(product)
    const threshold = getAlertThreshold(product)

    if (stock <= 0) {
      return { className: 'bg-rose-500', label: 'Rupture de stock' }
    }

    if (threshold > 0 && stock <= threshold) {
      return { className: 'bg-amber-400', label: `Stock critique (${formatFr(stock, 0)})` }
    }

    return { className: 'bg-emerald-500', label: `Stock disponible (${formatFr(stock, 0)})` }
  }

  return (
    <section className="space-y-4">

      {loading ? (
        <p className="text-[12px] text-slate-500 text-center py-12">Chargement des produits...</p>
      ) : filteredProducts.length === 0 ? (
        <p className="text-[12px] text-slate-500 text-center py-12">Aucun produit trouvé.</p>
      ) : (
        <div className="grid grid-cols-3 justify-items-center gap-3">
          {filteredProducts.map((product) => {
            const stock = getProductStock(product)
            const indicator = getStockIndicator(product)
            const quantity = quantities[product.id] ?? 1
            const isOutOfStock = stock <= 0

            return (
              <article
                key={product.id}
                className={`group relative grid w-[240px] min-h-[60px] grid-cols-[auto,1fr,auto] gap-3 overflow-hidden rounded-[16px] border border-white/45 bg-white/70 px-2 py-1.5 shadow-[0_6px_18px_-14px_rgba(15,23,42,0.3)] transition duration-200 backdrop-blur ${
                  isOutOfStock ? 'opacity-60' : 'hover:-translate-y-[2px]'
                }`}
              >
                <div className="absolute right-2 top-[-2px] z-10">
                  <span
                    className={`inline-block h-[8px] w-[8px] rounded-full shadow-sm ring-[1px] ring-white/50 ${indicator.className} opacity-60`}
                    title={indicator.label}
                  />
                </div>
                <div className="relative h-[48px] w-[48px] overflow-hidden rounded-[10px] bg-slate-100">
                  {product.image ? (
                    <img src={product.image} alt={product.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center text-slate-400">
                      <span className="msr text-[13px]">inventory_2</span>
                    </div>
                  )}
                </div>
                <div className="min-w-0 space-y-0.5 text-[8.2px] text-slate-700">
                  <div className="flex items-center gap-1.5">
                    <p className="whitespace-nowrap text-[9.4px] font-medium text-slate-800" title={product.name}>
                      {product.name}
                    </p>
                    {product.isPack ? (
                      <span className="inline-flex items-center rounded-full bg-purple-100 px-1 py-[1px] text-[7px] font-semibold uppercase tracking-[0.04em] text-purple-600">
                        Pack
                      </span>
                    ) : null}
                  </div>
                  <p className="whitespace-nowrap text-[8px] text-slate-600">{product.price ? `${formatFr(product.price, 2)} DH` : '—'}</p>
                  <p className={`whitespace-nowrap text-[8px] ${isOutOfStock ? 'font-semibold text-rose-500' : 'text-slate-600'}`}>
                    Stock: {formatFr(stock, 0)}
                  </p>
                </div>
                <div className="flex w-[120px] items-end gap-1.5 self-end justify-end">
                  <div className="flex h-6 w-[44px] items-center justify-between rounded-full border border-slate-200 bg-white/90 px-1 text-[7.6px] shadow-sm">
                    <button
                      type="button"
                      className="h-5 w-5 rounded-full text-slate-500 transition hover:bg-slate-100"
                      onClick={() => adjustQty(product.id, -1)}
                    >
                      <span className="text-[9.8px] leading-none">−</span>
                    </button>
                    <div className="w-[14px] text-center text-[7.6px] font-medium text-slate-700">{quantity}</div>
                    <button
                      type="button"
                      className="h-5 w-5 rounded-full text-slate-500 transition hover:bg-slate-100"
                      onClick={() => adjustQty(product.id, 1)}
                    >
                      <span className="text-[9.8px] leading-none">+</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => handleAddToCart(product)}
                    className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[#0f4f92]/70 text-white shadow-sm transition hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label="Ajouter au panier"
                  >
                    <svg viewBox="0 0 24 24" className="h-[11px] w-[11px]" fill="none">
                      <path
                        d="M3 3h1.8l1.6 9.2a1 1 0 0 0 .99.8H16a1 1 0 0 0 .97-.757l1.53-6.143H6"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="10" cy="19" r="1" fill="currentColor" />
                      <circle cx="17" cy="19" r="1" fill="currentColor" />
                    </svg>
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
