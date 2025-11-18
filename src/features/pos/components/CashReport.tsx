import { useEffect, useState } from 'react'
import type { CashRegister, DepotId } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type Props = {
  depotId: Extract<DepotId, 'sabaya' | 'charifa'>
}

export function CashReport({ depotId }: Props) {
  const [closedRegisters, setClosedRegisters] = useState<CashRegister[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    fetchClosedRegisters()
  }, [depotId])

  async function fetchClosedRegisters() {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('cash_register')
        .select('*')
        .eq('depot_id', depotId)
        .eq('status', 'closed')
        .order('closed_at', { ascending: false })
        .limit(10)

      if (error) throw error
      setClosedRegisters(data || [])
    } catch (error) {
      console.error('Error fetching closed registers:', error)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return <p className="text-[12px] text-slate-500 text-center py-8">Chargement...</p>
  }

  if (closedRegisters.length === 0) {
    return (
      <div className="rounded-2xl border border-white/60 bg-white/80 p-8 text-center shadow-sm backdrop-blur">
        <p className="text-[12px] text-slate-500">Aucun rapport de caisse disponible</p>
        <p className="text-[11px] text-slate-400 mt-1">
          Les rapports apparaîtront après la fermeture de caisse
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-slate-800">
        <span className="msr msr-thin text-[16px]" aria-hidden="true">
          insights
        </span>
        <h3 className="text-[13px] font-semibold">Rapports de caisse</h3>
      </div>

      {closedRegisters.map((register) => {
        const isBalanced = Math.abs(register.difference || 0) < 0.01

        return (
          <article
            key={register.id}
            className="rounded-3xl border border-white/60 bg-white/80 p-5 shadow-[0_18px_40px_rgba(15,23,42,0.08)] backdrop-blur space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[12px] font-semibold text-slate-900">
                  Caisse du {new Date(register.opened_at).toLocaleDateString('fr-FR')}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {new Date(register.opened_at).toLocaleTimeString('fr-FR')} –{' '}
                  {register.closed_at ? new Date(register.closed_at).toLocaleTimeString('fr-FR') : ''}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[10px] font-medium ${
                  isBalanced
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-700'
                }`}
              >
                <span className="msr msr-thin text-[13px]" aria-hidden="true">
                  {isBalanced ? 'check_circle' : 'warning'}
                </span>
                {isBalanced ? 'Équilibré' : 'Écart'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[11px]">
              {[
                { label: 'Ouverture', value: formatFr(register.opening_balance || 0, 2), accent: 'text-slate-600', bg: 'bg-white/90', border: 'border-slate-200' },
                { label: 'Attendu', value: formatFr(register.expected_balance || 0, 2), accent: 'text-indigo-600', bg: 'bg-indigo-50/60', border: 'border-indigo-100' },
                { label: 'Réel', value: formatFr(register.actual_balance || 0, 2), accent: 'text-emerald-600', bg: 'bg-emerald-50/60', border: 'border-emerald-100' },
              ].map((card) => (
                <div key={card.label} className={`rounded-2xl border ${card.border} ${card.bg} px-3 py-2`}>
                  <p className={`${card.accent}`}>{card.label}</p>
                  <p className="mt-1 text-[13px] font-semibold text-slate-900">{card.value} DH</p>
                </div>
              ))}

              <div
                className={`rounded-2xl border px-3 py-2 ${
                  isBalanced
                    ? 'border-emerald-100 bg-emerald-50/60'
                    : 'border-amber-100 bg-amber-50/60'
                }`}
              >
                <p className={isBalanced ? 'text-emerald-600' : 'text-amber-600'}>Écart</p>
                <p
                  className={`mt-1 text-[13px] font-semibold ${
                    isBalanced ? 'text-emerald-900' : 'text-amber-900'
                  }`}
                >
                  {register.difference && register.difference > 0 ? '+' : ''}
                  {formatFr(register.difference || 0, 2)} DH
                </p>
              </div>
            </div>

            {register.notes && (
              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Notes</p>
                <p className="text-[11px] text-slate-700 mt-1">{register.notes}</p>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
