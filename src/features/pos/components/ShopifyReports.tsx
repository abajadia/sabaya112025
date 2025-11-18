import { useMemo, useState } from 'react'
import type { DepotId, SaleWithLines } from '@/shared/pos/types'
import { formatFr } from '@/shared/utils/number'
import { exportShopifySalesReport } from '@/shared/utils/excel'

type Props = {
  depotId: Extract<DepotId, 'shopifyCasa' | 'shopifyTetouan'>
  sales: SaleWithLines[]
  since?: string | null
  loading?: boolean
}

const DEPOT_LABELS: Record<Props['depotId'], string> = {
  shopifyCasa: 'Shopify Casablanca',
  shopifyTetouan: 'Shopify Tétouan',
}

const icons = ['stacked_bar_chart', 'local_shipping', 'payments', 'sell', 'speed', 'pie_chart']

export function ShopifyReports({ depotId, sales, since, loading = false }: Props) {
  const [exporting, setExporting] = useState(false)

  const summary = useMemo(() => {
    if (!sales.length) {
      return {
        orders: 0,
        gross: 0,
        shipping: 0,
        net: 0,
        avgOrder: 0,
        avgShipping: 0,
        shippingRatio: 0,
      }
    }
    let gross = 0
    let shipping = 0
    sales.forEach((sale) => {
      gross += sale.total_amount ?? 0
      shipping += sale.shipping_fee ?? 0
    })
    const net = gross - shipping
    return {
      orders: sales.length,
      gross,
      shipping,
      net,
      avgOrder: sales.length ? gross / sales.length : 0,
      avgShipping: sales.length ? shipping / sales.length : 0,
      shippingRatio: gross > 0 ? (shipping / gross) * 100 : 0,
    }
  }, [sales])

  const recentSales = useMemo(() => {
    return [...sales]
      .sort((a, b) => b.sale_date.localeCompare(a.sale_date))
      .slice(0, 8)
      .map((sale) => {
        const shipping = sale.shipping_fee ?? 0
        const total = sale.total_amount ?? 0
        const net = total - shipping
        const saleDate = new Date(sale.sale_date || sale.created_at)
        return {
          id: sale.id,
          label: sale.sale_number || sale.id.slice(0, 8),
          customer: sale.contact?.full_name || sale.contact?.company || '—',
          total,
          shipping,
          net,
          when: new Intl.DateTimeFormat('fr-FR', {
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(saleDate),
        }
      })
  }, [sales])

  const sinceLabel = useMemo(() => {
    if (!since) return 'Toutes les périodes'
    const parsed = new Date(since)
    if (Number.isNaN(parsed.getTime())) return 'Toutes les périodes'
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed)
  }, [since])

  const handleExport = async () => {
    if (!sales.length) return
    setExporting(true)
    try {
      await exportShopifySalesReport({
        sales,
        depotLabel: DEPOT_LABELS[depotId],
        since,
      })
    } finally {
      setExporting(false)
    }
  }

  const metricCards = [
    { label: 'Chiffre d’affaires', value: `${formatFr(summary.gross, 2)} DH` },
    { label: 'Frais de livraison', value: `${formatFr(summary.shipping, 2)} DH` },
    { label: 'Net hors livraison', value: `${formatFr(summary.net, 2)} DH` },
    { label: 'Commandes', value: String(summary.orders) },
    { label: 'Panier moyen', value: `${formatFr(summary.avgOrder, 2)} DH` },
    { label: 'Livraison moyenne', value: `${formatFr(summary.avgShipping, 2)} DH` },
  ]

  return (
    <section className="rounded-[26px] border border-white/55 bg-white/85 px-5 py-5 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Rapport Shopify
          </p>
          <h3 className="text-[15px] font-semibold text-slate-800">
            {DEPOT_LABELS[depotId]}
          </h3>
          <p className="text-[11px] text-slate-500">Depuis {sinceLabel}</p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={!sales.length || exporting}
          className="inline-flex items-center gap-2 rounded-full border border-emerald-200/70 bg-emerald-50/70 px-4 py-2 text-[11px] font-semibold text-emerald-600 transition hover:bg-white/90 focus:outline-none focus:ring-2 focus:ring-emerald-300/60 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="msr text-[16px]">{exporting ? 'hourglass_empty' : 'file_download'}</span>
          {exporting ? 'Export…' : 'Exporter (.xlsx)'}
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {metricCards.map((card, index) => (
          <div
            key={card.label}
            className="flex items-center gap-3 rounded-[22px] border border-slate-100 bg-white px-4 py-3 shadow-sm"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900/5 text-slate-600">
              <span className="msr text-[18px]">{icons[index % icons.length]}</span>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">{card.label}</p>
              <p className="text-[14px] font-semibold text-slate-800">{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-2xl border border-slate-100 bg-white/90">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
          <p className="text-[12px] font-semibold text-slate-700">Transactions récentes</p>
          <span className="text-[11px] text-slate-500">
            Frais de livraison = {summary.shippingRatio.toFixed(1)}%
          </span>
        </div>
        {loading ? (
          <p className="px-4 py-6 text-center text-[12px] text-slate-500">Calcul des statistiques…</p>
        ) : recentSales.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-slate-500">
            Aucune vente pendant cette période.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentSales.map((sale) => (
              <div key={sale.id} className="grid grid-cols-12 gap-3 px-4 py-3 text-[12px] text-slate-600">
                <div className="col-span-3">
                  <p className="font-semibold text-slate-800">{sale.label}</p>
                  <p className="text-[11px] text-slate-500">{sale.when}</p>
                </div>
                <div className="col-span-3 truncate">{sale.customer}</div>
                <div className="col-span-2 text-right font-semibold text-slate-800">
                  {formatFr(sale.total, 2)} DH
                </div>
                <div className="col-span-2 text-right text-slate-500">
                  {formatFr(sale.shipping, 2)} DH
                </div>
                <div className="col-span-2 text-right text-emerald-600">
                  {formatFr(sale.net, 2)} DH
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
