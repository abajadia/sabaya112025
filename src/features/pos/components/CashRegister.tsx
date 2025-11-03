import { useEffect, useState } from 'react'
import type { CashRegister as CashRegisterType, DepotId } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type Props = {
  depotId: Extract<DepotId, 'sabaya' | 'charifa'>
  onRegisterChange?: (register: CashRegisterType | null) => void
}

export function CashRegister({ depotId, onRegisterChange }: Props) {
  const [register, setRegister] = useState<CashRegisterType | null>(null)
  const [openingBalance, setOpeningBalance] = useState(0)
  const [actualBalance, setActualBalance] = useState(0)
  const [notes, setNotes] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)

  useEffect(() => {
    fetchActiveRegister()
  }, [depotId])

  async function fetchActiveRegister() {
    try {
      const { data, error } = await supabase
        .from('cash_register')
        .select('*')
        .eq('depot_id', depotId)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .single()

      if (error && error.code !== 'PGRST116') throw error

      setRegister(data || null)
      onRegisterChange?.(data || null)
    } catch (error) {
      console.error('Error fetching cash register:', error)
    }
  }

  async function handleOpenRegister() {
    if (openingBalance < 0) {
      alert('Le solde d\'ouverture doit être positif')
      return
    }

    setIsProcessing(true)

    try {
      const { data, error } = await supabase
        .from('cash_register')
        .insert({
          depot_id: depotId,
          opening_balance: openingBalance,
          status: 'open',
          opened_at: new Date().toISOString(),
        })
        .select()
        .single()

      if (error) throw error

      setRegister(data)
      onRegisterChange?.(data)
      setOpeningBalance(0)
      alert('Caisse ouverte avec succès')
    } catch (error) {
      console.error('Error opening cash register:', error)
      alert('Erreur lors de l\'ouverture de la caisse')
    } finally {
      setIsProcessing(false)
    }
  }

  async function handleCloseRegister() {
    if (!register) return

    if (actualBalance < 0) {
      alert('Le solde réel doit être positif')
      return
    }

    setIsProcessing(true)

    try {
      // Calculate expected balance
      const { data: movements, error: movementsError } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cash_register_id', register.id)

      if (movementsError) throw movementsError

      const totalIn = movements
        ?.filter((m) => m.type === 'in' || m.type === 'sale')
        .reduce((sum, m) => sum + (m.amount || 0), 0) || 0

      const totalOut = movements
        ?.filter((m) => m.type === 'out')
        .reduce((sum, m) => sum + (m.amount || 0), 0) || 0

      const expectedBalance = (register.opening_balance || 0) + totalIn - totalOut
      const difference = actualBalance - expectedBalance

      const { error } = await supabase
        .from('cash_register')
        .update({
          status: 'closed',
          closing_balance: actualBalance,
          expected_balance: expectedBalance,
          actual_balance: actualBalance,
          difference: difference,
          closed_at: new Date().toISOString(),
          notes: notes || null,
        })
        .eq('id', register.id)

      if (error) throw error

      alert(`Caisse fermée avec succès. Écart : ${formatFr(difference, 2)} DH`)

      setRegister(null)
      onRegisterChange?.(null)
      setActualBalance(0)
      setNotes('')
    } catch (error) {
      console.error('Error closing cash register:', error)
      alert('Erreur lors de la fermeture de la caisse')
    } finally {
      setIsProcessing(false)
    }
  }

  if (register && register.status === 'open') {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-4">
        <div>
          <h3 className="text-[13px] font-semibold text-emerald-900 mb-2">💰 Caisse Ouverte</h3>
          <div className="space-y-2 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-emerald-700">Solde d'ouverture</span>
              <span className="font-semibold text-emerald-900">
                {formatFr(register.opening_balance || 0, 2)} DH
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-emerald-700">Ouvert le</span>
              <span className="font-medium text-emerald-800">
                {new Date(register.opened_at).toLocaleString('fr-FR')}
              </span>
            </div>
          </div>
        </div>

        <div className="border-t border-emerald-200 pt-4">
          <h4 className="text-[12px] font-semibold text-emerald-900 mb-3">Fermeture de caisse</h4>

          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-medium text-emerald-700 block mb-1">
                Solde réel compté (DH)
              </label>
              <input
                type="number"
                min={0}
                step={0.01}
                value={actualBalance}
                onChange={(e) => setActualBalance(Number(e.target.value))}
                className="h-9 w-full rounded-xl border border-emerald-300 bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-200"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-emerald-700 block mb-1">
                Notes (optionnel)
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-[12px] text-slate-700 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-200"
                placeholder="Remarques sur la fermeture de caisse..."
              />
            </div>

            <button
              type="button"
              disabled={isProcessing || actualBalance === 0}
              onClick={handleCloseRegister}
              className="w-full rounded-full bg-emerald-600 py-2.5 text-[12px] font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Fermer la caisse
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
      <div>
        <h3 className="text-[13px] font-semibold text-slate-800 mb-2">💰 Caisse Fermée</h3>
        <p className="text-[11px] text-slate-600">Ouvrez la caisse pour commencer à enregistrer des ventes</p>
      </div>

      <div>
        <label className="text-[11px] font-medium text-slate-700 block mb-1">
          Solde d'ouverture (DH)
        </label>
        <input
          type="number"
          min={0}
          step={0.01}
          value={openingBalance}
          onChange={(e) => setOpeningBalance(Number(e.target.value))}
          className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200"
        />
      </div>

      <button
        type="button"
        disabled={isProcessing}
        onClick={handleOpenRegister}
        className="w-full rounded-full bg-blue-600 py-2.5 text-[12px] font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Ouvrir la caisse
      </button>
    </div>
  )
}
