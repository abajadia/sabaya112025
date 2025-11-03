import { useEffect, useMemo, useState } from 'react'
import type { DepotId, ShopifyOrder } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type Props = {
  depotId: Extract<DepotId, 'shopifyCasa' | 'shopifyTetouan'>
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
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)

  useEffect(() => {
    void fetchOrders()
  }, [depotId])

  type FetchOptions = { silent?: boolean }

  async function fetchOrders(options: FetchOptions = {}) {
    if (!options.silent) {
      setOrdersLoading(true)
    }
    try {
      // Fetch sales from this Shopify depot
      const { data, error } = await supabase
        .from('sales')
        .select('*')
        .eq('depot_id', depotId)
        .order('sale_date', { ascending: false })
        .limit(50)

      if (error) throw error

      // Transform to ShopifyOrder format
      const shopifyOrders: ShopifyOrder[] = (data || []).map((sale) => ({
        id: sale.id,
        order_number: sale.sale_number || '',
        customer_name: sale.notes || '',
        total_amount: sale.total_amount || 0,
        status: 'completed',
        synced_at: sale.created_at,
        created_at: sale.sale_date,
      }))

      setOrders(shopifyOrders)

      // Get last sync time
      if (shopifyOrders.length > 0) {
        setLastSync(shopifyOrders[0].synced_at || null)
      }
      setSyncError(null)
    } catch (error) {
      console.error('Error fetching Shopify orders:', error)
      setSyncError("Impossible de récupérer les ventes Shopify.")
    } finally {
      if (!options.silent) {
        setOrdersLoading(false)
      }
    }
  }

  async function handleSync() {
    setSyncError(null)
    setSyncing(true)
    try {
      const { data, error } = await supabase.functions.invoke('shopify-sync', {
        body: { depotId },
      })
      if (error) throw error
      const lastOrder =
        typeof data?.stats?.lastOrderCreatedAt === 'string' ? data.stats.lastOrderCreatedAt : null
      if (lastOrder) setLastSync(lastOrder)
    } catch (error) {
      console.error('Error syncing Shopify:', error)
      setSyncError(resolveSyncErrorMessage(error))
    } finally {
      setSyncing(false)
      await fetchOrders({ silent: true })
    }
  }

  const depotName = depotId === 'shopifyCasa' ? 'Casablanca' : 'Tétouan'
  const formattedLastSync = useMemo(() => formatDateTime(lastSync), [lastSync])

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
          {orders.map((order) => (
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
        </div>
      )}

      <aside className="mt-auto rounded-[26px] border border-white/55 bg-white/80 px-5 py-4 text-[11px] text-slate-500 shadow-[0_10px_28px_rgba(15,23,42,0.05)] backdrop-blur">
        <div className="flex items-start gap-2.5">
          <span className="msr text-[18px] text-emerald-500">info</span>
          <p className="leading-relaxed">
            Les ventes Shopify sont automatiquement intégrées. Vérifiez simplement que le stock associé
            aux dépôts Shopify reste cohérent lors de vos inventaires.
          </p>
        </div>
      </aside>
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
