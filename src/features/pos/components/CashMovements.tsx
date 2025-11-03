import { useEffect, useState } from 'react'
import type { CashRegister, CashMovement, CashMovementType } from '@/shared/pos/types'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type Props = {
  register: CashRegister
  onMovementAdded?: () => void
}

export function CashMovements({ register, onMovementAdded }: Props) {
  const [movements, setMovements] = useState<CashMovement[]>([])
  const [showAddForm, setShowAddForm] = useState(false)
  const [type, setType] = useState<Exclude<CashMovementType, 'sale'>>('in')
  const [amount, setAmount] = useState(0)
  const [description, setDescription] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)

  useEffect(() => {
    fetchMovements()
  }, [register.id])

  async function fetchMovements() {
    try {
      const { data, error } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cash_register_id', register.id)
        .order('created_at', { ascending: false })

      if (error) throw error
      setMovements(data || [])
    } catch (error) {
      console.error('Error fetching cash movements:', error)
    }
  }

  async function handleAddMovement() {
    if (amount <= 0) {
      alert('Le montant doit être positif')
      return
    }

    if (!description.trim()) {
      alert('La description est requise')
      return
    }

    setIsProcessing(true)

    try {
      const { error } = await supabase.from('cash_movements').insert({
        cash_register_id: register.id,
        type,
        amount,
        description,
      })

      if (error) throw error

      alert('Mouvement ajouté avec succès')
      setAmount(0)
      setDescription('')
      setShowAddForm(false)
      fetchMovements()
      onMovementAdded?.()
    } catch (error) {
      console.error('Error adding cash movement:', error)
      alert('Erreur lors de l\'ajout du mouvement')
    } finally {
      setIsProcessing(false)
    }
  }

  const totalIn = movements
    .filter((m) => m.type === 'in' || m.type === 'sale')
    .reduce((sum, m) => sum + (m.amount || 0), 0)

  const totalOut = movements
    .filter((m) => m.type === 'out')
    .reduce((sum, m) => sum + (m.amount || 0), 0)

  const currentBalance = (register.opening_balance || 0) + totalIn - totalOut

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
        <h3 className="text-[13px] font-semibold text-blue-900 mb-3">💸 Mouvements de caisse</h3>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="rounded-xl border border-green-200 bg-green-50 p-2">
            <p className="text-[10px] text-green-700">Entrées</p>
            <p className="text-[13px] font-semibold text-green-800">
              +{formatFr(totalIn, 2)} DH
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-2">
            <p className="text-[10px] text-rose-700">Sorties</p>
            <p className="text-[13px] font-semibold text-rose-800">
              -{formatFr(totalOut, 2)} DH
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-blue-300 bg-white p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-blue-700">Solde actuel</span>
            <span className="text-[14px] font-bold text-blue-900">
              {formatFr(currentBalance, 2)} DH
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm(!showAddForm)}
          className="mt-3 w-full rounded-full bg-blue-600 py-2 text-[11px] font-semibold text-white transition hover:bg-blue-700"
        >
          {showAddForm ? 'Annuler' : '+ Ajouter un mouvement'}
        </button>
      </div>

      {showAddForm && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1">
              Type de mouvement
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setType('in')}
                className={`flex-1 rounded-lg border py-2 text-[11px] font-medium transition ${
                  type === 'in'
                    ? 'border-green-500 bg-green-100 text-green-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                Entrée
              </button>
              <button
                type="button"
                onClick={() => setType('out')}
                className={`flex-1 rounded-lg border py-2 text-[11px] font-medium transition ${
                  type === 'out'
                    ? 'border-rose-500 bg-rose-100 text-rose-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                Sortie
              </button>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1">
              Montant (DH)
            </label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200"
              placeholder="Ex: Dépôt banque, Achat fournitures..."
            />
          </div>

          <button
            type="button"
            disabled={isProcessing || amount <= 0 || !description.trim()}
            onClick={handleAddMovement}
            className="w-full rounded-full bg-emerald-600 py-2 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Enregistrer
          </button>
        </div>
      )}

      <div className="space-y-2 max-h-[300px] overflow-y-auto">
        {movements.length === 0 ? (
          <p className="text-[11px] text-slate-500 text-center py-4">Aucun mouvement pour le moment</p>
        ) : (
          movements.map((movement) => (
            <div
              key={movement.id}
              className={`rounded-xl border p-2 ${
                movement.type === 'sale'
                  ? 'border-blue-200 bg-blue-50'
                  : movement.type === 'in'
                    ? 'border-green-200 bg-green-50'
                    : 'border-rose-200 bg-rose-50'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-medium text-slate-800">
                  {movement.description}
                </span>
                <span
                  className={`text-[12px] font-semibold ${
                    movement.type === 'sale' || movement.type === 'in'
                      ? 'text-green-700'
                      : 'text-rose-700'
                  }`}
                >
                  {movement.type === 'out' ? '-' : '+'}
                  {formatFr(movement.amount || 0, 2)} DH
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-500">
                <span className={`px-2 py-0.5 rounded-full ${
                  movement.type === 'sale'
                    ? 'bg-blue-200 text-blue-700'
                    : movement.type === 'in'
                      ? 'bg-green-200 text-green-700'
                      : 'bg-rose-200 text-rose-700'
                }`}>
                  {movement.type === 'sale' ? 'Vente' : movement.type === 'in' ? 'Entrée' : 'Sortie'}
                </span>
                <span>{new Date(movement.created_at).toLocaleString('fr-FR')}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
