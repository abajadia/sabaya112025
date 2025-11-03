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
      <h3 className="text-[13px] font-semibold text-slate-800">📊 Rapports de caisse</h3>

      {closedRegisters.map((register) => {
        const isBalanced = Math.abs(register.difference || 0) < 0.01

        return (
          <article
            key={register.id}
            className="rounded-2xl border border-white/60 bg-white/80 p-4 shadow-sm backdrop-blur"
          >
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="text-[12px] font-semibold text-slate-800">
                  Caisse du {new Date(register.opened_at).toLocaleDateString('fr-FR')}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {new Date(register.opened_at).toLocaleTimeString('fr-FR')} -{' '}
                  {register.closed_at ? new Date(register.closed_at).toLocaleTimeString('fr-FR') : ''}
                </p>
              </div>
              <span
                className={`inline-block rounded-full px-3 py-1 text-[10px] font-medium ${
                  isBalanced
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {isBalanced ? '✓ Équilibré' : '⚠ Écart'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                <p className="text-slate-600">Ouverture</p>
                <p className="font-semibold text-slate-800">
                  {formatFr(register.opening_balance || 0, 2)} DH
                </p>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50 p-2">
                <p className="text-blue-700">Attendu</p>
                <p className="font-semibold text-blue-800">
                  {formatFr(register.expected_balance || 0, 2)} DH
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2">
                <p className="text-emerald-700">Réel</p>
                <p className="font-semibold text-emerald-800">
                  {formatFr(register.actual_balance || 0, 2)} DH
                </p>
              </div>

              <div
                className={`rounded-xl border p-2 ${
                  isBalanced
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-amber-200 bg-amber-50'
                }`}
              >
                <p className={isBalanced ? 'text-emerald-700' : 'text-amber-700'}>Écart</p>
                <p
                  className={`font-semibold ${
                    isBalanced ? 'text-emerald-800' : 'text-amber-800'
                  }`}
                >
                  {register.difference && register.difference > 0 ? '+' : ''}
                  {formatFr(register.difference || 0, 2)} DH
                </p>
              </div>
            </div>

            {register.notes && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2">
                <p className="text-[10px] text-slate-600 mb-0.5">Notes</p>
                <p className="text-[11px] text-slate-700">{register.notes}</p>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
