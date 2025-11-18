import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DepotId, SaleWithLines, ShopifyOrder } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'
import { getSalesWithLines } from '@/shared/api/pos'
import { ShopifyReports } from './ShopifyReports'

type Props = {
  depotId: Extract<DepotId, 'shopifyCasa' | 'shopifyTetouan'>
}

type RangePreset = '7' | '30' | '90' | 'custom'

const RANGE_PRESETS: Array<{ key: RangePreset; label: string; days?: number }> = [
  { key: '7', label: '7 jours', days: 7 },
  { key: '30', label: '30 jours', days: 30 },
  { key: '90', label: '90 jours', days: 90 },
]

const getIsoDaysAgo = (days: number): string => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date.toISOString()
}

const isoToInputValue = (iso?: string | null): string => {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
}

const inputToIso = (value: string): string | null => {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString()
}

function formatDateTime(value: string | null) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed)
}

export function ShopifyPOS({ depotId }: Props) {
  const [orders, setOrders] = useState<ShopifyOrder[]>([])
  const [shopifySales, setShopifySales] = useState<SaleWithLines[]>([])
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [ordersPerPage, setOrdersPerPage] = useState<10 | 50 | 100>(10)
  const [orderPage, setOrderPage] = useState(1)
  const [rangePreset, setRangePreset] = useState<RangePreset>('30')
  const [reportSince, setReportSince] = useState<string>(() => getIsoDaysAgo(30))
  const [sinceInput, setSinceInput] = useState<string>(() => isoToInputValue(getIsoDaysAgo(30)))
  const syncingRef = useRef(false)
  const AUTO_SYNC_INTERVAL_MS = 60 * 1000

  const totalOrders = orders.length
  const totalOrderPages = totalOrders === 0 ? 1 : Math.ceil(totalOrders / ordersPerPage)
  const pageOffset = (orderPage - 1) * ordersPerPage

  const paginatedOrders = useMemo(() => {
    return orders.slice(pageOffset, pageOffset + ordersPerPage)
  }, [orders, pageOffset, ordersPerPage])

  const pageStart = totalOrders === 0 ? 0 : pageOffset + 1
  const pageEnd = totalOrders === 0 ? 0 : Math.min(totalOrders, pageOffset + paginatedOrders.length)
  const canGoPrev = orderPage > 1
  const canGoNext = orderPage < totalOrderPages

  const fetchOrders = useCallback(
    async (options: FetchOptions = {}) => {
      if (!options.silent) {
        setOrdersLoading(true)
      }
      try {
        const sales = await getSalesWithLines({
          depotIds: [depotId],
          limit: 500,
          since: reportSince,
        })
        setShopifySales(sales)
        const shopifyOrders: ShopifyOrder[] = sales.map((sale) => ({
          id: sale.id,
          order_number: sale.sale_number || '',
          customer_name: sale.notes || sale.contact?.full_name || '',
          total_amount: sale.total_amount || 0,
          status: 'completed',
          synced_at: sale.created_at,
          created_at: sale.sale_date,
        }))

        setOrders(shopifyOrders)
        if (shopifyOrders.length > 0) {
          setLastSync(shopifyOrders[0].synced_at || null)
        }
        setSyncError(null)
      } catch (error) {
        console.error('Error fetching Shopify orders:', error)
        setShopifySales([])
        setSyncError("Impossible de récupérer les ventes Shopify.")
      } finally {
        if (!options.silent) {
          setOrdersLoading(false)
        }
      }
    },
    [depotId, reportSince]
  )

  useEffect(() => {
    void fetchOrders()
  }, [fetchOrders])

  useEffect(() => {
    setOrderPage(1)
  }, [ordersPerPage, orders, depotId])

  useEffect(() => {
    setOrderPage((prev) => Math.min(prev, totalOrderPages))
  }, [totalOrderPages])

  useEffect(() => {
    setSinceInput(isoToInputValue(reportSince))
  }, [reportSince])

  type FetchOptions = { silent?: boolean }

  useEffect(() => {
    syncingRef.current = syncing
  }, [syncing])

  const handleSync = useCallback(async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    setSyncError(null)
    setSyncing(true)
    try {
      const functionName = depotId === 'shopifyCasa' ? 'shopify-sync-casa' : 'shopify-sync-tetouan'
      const { data, error } = await supabase.functions.invoke(functionName, {
        body: {},
      })
      if (error) throw error
      const lastOrder =
        typeof data?.stats?.lastOrderCreatedAt === 'string' ? data.stats.lastOrderCreatedAt : null
      if (lastOrder) setLastSync(lastOrder)
    } catch (error) {
      console.error('Error syncing Shopify:', error)
      setSyncError(resolveSyncErrorMessage(error))
    } finally {
      syncingRef.current = false
      setSyncing(false)
      await fetchOrders({ silent: true })
    }
  }, [depotId, fetchOrders])

  useEffect(() => {
    void handleSync()
    const intervalId = window.setInterval(() => {
      void handleSync()
    }, AUTO_SYNC_INTERVAL_MS)
    return () => {
      window.clearInterval(intervalId)
    }
  }, [handleSync])

  const depotName = depotId === 'shopifyCasa' ? 'Casablanca' : 'Tétouan'
  const formattedLastSync = useMemo(() => formatDateTime(lastSync), [lastSync])
  const sinceDisplay = useMemo(() => formatDateTime(reportSince), [reportSince])
  const goToPreviousPage = () => setOrderPage((prev) => Math.max(1, prev - 1))
  const goToNextPage = () => setOrderPage((prev) => Math.min(totalOrderPages, prev + 1))

  const applyPreset = (preset: Extract<RangePreset, '7' | '30' | '90'>) => {
    const match = RANGE_PRESETS.find((entry) => entry.key === preset)
    if (!match?.days) return
    setRangePreset(preset)
    setReportSince(getIsoDaysAgo(match.days))
  }

  const applyCustomSince = () => {
    const iso = inputToIso(sinceInput)
    if (!iso) return
    setRangePreset('custom')
    setReportSince(iso)
  }

  return (
    <div className="flex h-full flex-col gap-6">
      <section className="rounded-[26px] border border-white/55 bg-white/80 px-5 py-5 shadow-[0_12px_30px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-[18px] bg-gradient-to-br from-emerald-400/90 via-emerald-500/85 to-emerald-600/85 text-white shadow-[0_14px_30px_rgba(16,185,129,0.35)] ring-1 ring-emerald-100/70">
              <span className="msr msr-thin text-[20px] leading-none">storefront</span>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
                Shopify
              </p>
              <h3 className="text-[14px] font-semibold text-slate-800">
                Ventes {depotName}
              </h3>
            </div>
          </div>
          <div className="flex flex-col gap-2 text-slate-500 sm:items-end">
            {formattedLastSync ? (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="msr text-[15px] text-emerald-500">schedule</span>
                <span className="font-medium text-slate-600">Dernière synchro</span>
                <span>{formattedLastSync}</span>
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="msr text-[15px] text-emerald-500">cloud_sync</span>
                <span>Synchronisation automatique active</span>
              </p>
            )}
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className={`inline-flex items-center gap-1 rounded-full border border-emerald-200/70 bg-white/70 px-3 py-1.5 text-[11px] font-medium text-emerald-600 transition hover:bg-white/90 focus:outline-none focus:ring-2 focus:ring-emerald-300/60 ${
                syncing ? 'cursor-wait opacity-70' : ''
              }`}
            >
              <span className={`msr text-[14px] ${syncing ? 'animate-spin text-emerald-500' : 'text-emerald-500'}`}>
                refresh
              </span>
              {syncing ? 'Synchronisation…' : 'Actualiser'}
            </button>
            {syncError ? (
              <span className="text-[10px] font-medium text-rose-500 sm:text-right">{syncError}</span>
            ) : null}
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          Commandes synchronisées automatiquement depuis Shopify. Les ventes et stocks sont
          harmonisés avec le reste du point de vente.
        </p>
      </section>

      <section className="rounded-[24px] border border-white/60 bg-white/80 px-4 py-4 shadow-[0_12px_30px_rgba(15,23,42,0.06)] backdrop-blur">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Période du rapport
            </p>
            <p className="text-[13px] font-semibold text-slate-800">Depuis {sinceDisplay ?? '—'}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="inline-flex rounded-full border border-slate-200 bg-slate-50/70 p-0.5">
              {RANGE_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() =>
                    preset.days && applyPreset(preset.key as Extract<RangePreset, '7' | '30' | '90'>)
                  }
                  className={`h-8 px-3 text-[11px] font-semibold rounded-full transition ${
                    rangePreset === preset.key
                      ? 'bg-slate-900 text-white shadow'
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="datetime-local"
                value={sinceInput}
                onChange={(event) => setSinceInput(event.target.value)}
                className="h-9 rounded-full border border-slate-200 bg-white/90 px-3 text-[11px] text-slate-700 outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-200"
              />
              <button
                type="button"
                onClick={applyCustomSince}
                className="h-9 rounded-full bg-slate-900/85 px-4 text-[11px] font-semibold text-white shadow hover:bg-slate-900"
              >
                Appliquer
              </button>
            </div>
          </div>
        </div>
      </section>

      {ordersLoading ? (
        <p className="py-10 text-center text-[12px] text-slate-500">
          Chargement des commandes Shopify…
        </p>
      ) : orders.length === 0 ? (
        <div className="rounded-[26px] border border-white/55 bg-white/80 px-6 py-12 text-center text-[12px] text-slate-500 shadow-[0_12px_30px_rgba(15,23,42,0.06)] backdrop-blur-sm">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <span className="msr msr-thin text-[18px]">inventory_2</span>
          </div>
          <p className="font-medium text-slate-600">Aucune commande Shopify pour le moment</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Les nouvelles commandes apparaîtront ici dès leur synchronisation.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {paginatedOrders.map((order) => (
            <article
              key={order.id}
              className="rounded-2xl border border-white/60 bg-white/80 p-4 shadow-sm backdrop-blur transition hover:border-emerald-100/70 hover:shadow-[0_20px_40px_rgba(16,185,129,0.08)]"
            >
              <div className="flex items-start justify-between mb-2">
                <div>
                  <p className="text-[13px] font-semibold text-slate-800 leading-snug">
                    Commande #{order.order_number}
                  </p>
                  {order.customer_name && (
                    <p className="text-[11px] text-slate-500 mt-0.5">{order.customer_name}</p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[13px] font-semibold text-emerald-600">
                    {formatFr(order.total_amount, 2)} DH
                  </p>
                  <span className="inline-flex items-center gap-1 mt-1 rounded-full border border-emerald-200/70 bg-emerald-50/60 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-emerald-600">
                    <span className="msr text-[12px] text-emerald-500">check_circle</span>
                    {order.status}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="msr text-[13px] text-slate-400">event</span>
                  {formatDateTime(order.created_at) ?? 'Date inconnue'}
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <span className="msr text-[13px]">cloud_done</span>
                  Synchronisée
                </span>
              </div>
            </article>
          ))}

          <div className="flex flex-wrap items-center gap-3 rounded-[22px] border border-white/60 bg-white/70 px-4 py-3 text-[10px] text-slate-500 shadow-[0_10px_24px_rgba(15,23,42,0.06)]">
            <p className="min-w-[110px] text-slate-600">
              {`${pageStart}-${pageEnd} sur ${totalOrders}`}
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
                  Page {orderPage} / {totalOrderPages}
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
                const isActive = ordersPerPage === option
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setOrdersPerPage(option)}
                    className={`h-8 min-w-[40px] rounded-2xl px-3 text-[10px] font-medium transition-colors ${
                      isActive ? 'bg-white/70 text-slate-900 shadow' : 'text-slate-600 hover:bg-black/10'
                    }`}
                    aria-pressed={isActive}
                  >
                    <span aria-hidden="true">{option}</span>
                    <span className="sr-only">{`Afficher ${option} commandes`}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <ShopifyReports
        depotId={depotId}
        sales={shopifySales}
        since={reportSince}
        loading={ordersLoading || syncing}
      />
    </div>
  )
}

function resolveSyncErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const message = typeof (error as { message?: unknown }).message === 'string' ? (error as { message: string }).message : null
    if (message?.includes('Failed to send a request to the Edge Function')) {
      return "Connexion impossible à la fonction Shopify. Vérifiez que l'Edge Function \"shopify-sync\" est déployée sur Supabase."
    }
    if (message?.toLowerCase().includes('not found')) {
      return "La fonction Shopify \"shopify-sync\" n'a pas été trouvée côté Supabase."
    }
  }
  return "Impossible d'actualiser Shopify pour le moment."
}
