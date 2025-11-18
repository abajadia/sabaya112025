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
      <div className="rounded-3xl border border-white/50 bg-white/75 p-5 shadow-[0_18px_40px_rgba(15,23,42,0.1)] backdrop-blur space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="msr msr-thin text-[18px] text-emerald-500" aria-hidden="true">
              lock_open_right
            </span>
            <h3 className="text-[15px] font-semibold text-slate-700">Caisse ouverte</h3>
          </div>
          <div className="rounded-2xl border border-emerald-100/80 bg-emerald-50/70 px-3 py-1.5 text-[11px] font-medium text-emerald-700">
            {formatFr(register.opening_balance || 0, 2)} DH
          </div>
        </div>

        <div className="grid gap-3 text-[12px]">
          <div className="flex items-center justify-between rounded-2xl border border-slate-100/80 bg-white/80 px-3 py-2">
            <span className="text-slate-500">Solde d'ouverture</span>
            <span className="font-semibold text-slate-700">{formatFr(register.opening_balance || 0, 2)} DH</span>
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-slate-100/80 bg-white/80 px-3 py-2">
            <span className="text-slate-500">Ouvert le</span>
            <span className="font-medium text-slate-700">{new Date(register.opened_at).toLocaleString('fr-FR')}</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-100/80 bg-slate-100/70 p-5 flex flex-col gap-6">
          <div className="flex items-center gap-2 text-[12px] font-medium text-slate-700">
            <span className="msr msr-thin text-[16px] text-rose-500" aria-hidden="true">
              inventory_2
            </span>
            Fermeture de caisse
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1 pl-3">
                Solde réel compté
              </label>
              <input
                type="number"
                min={0}
                step={0.01}
                value={actualBalance}
                onChange={(e) => setActualBalance(Number(e.target.value))}
                className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-600 block mb-1 pl-3">Notes</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <button
              type="button"
              disabled={isProcessing || actualBalance === 0}
              onClick={handleCloseRegister}
              className="pt-1 w-full rounded-2xl bg-slate-900 py-2.5 text-[12px] font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Fermer la caisse
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-3xl border border-white/50 bg-white/75 p-5 shadow-[0_18px_40px_rgba(15,23,42,0.1)] backdrop-blur space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="msr msr-thin text-[18px] text-slate-500" aria-hidden="true">
            lock
          </span>
          <h3 className="text-[15px] font-semibold text-slate-700">Caisse fermée</h3>
        </div>
        <div className="rounded-full border border-slate-200 px-3 py-1 text-[11px] text-slate-500 bg-white/80">
          En attente d'ouverture
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-[11px] font-medium text-slate-600 block">
          Solde d'ouverture (DH)
        </label>
        <input
          type="number"
          min={0}
          step={0.01}
          value={openingBalance}
          onChange={(e) => setOpeningBalance(Number(e.target.value))}
          className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
        />
      </div>

      <button
        type="button"
        disabled={isProcessing}
        onClick={handleOpenRegister}
        className="w-full rounded-2xl bg-slate-900 py-2.5 text-[12px] font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Ouvrir la caisse
      </button>
    </div>
  )
}
