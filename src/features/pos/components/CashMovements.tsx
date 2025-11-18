import { useEffect, useMemo, useState } from 'react'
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
  const [beneficiary, setBeneficiary] = useState('')
  const [family, setFamily] = useState('')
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
      const beneficiaryValue = beneficiary.trim() || null
      const familyValue = family.trim() || null

      const { error } = await supabase.from('cash_movements').insert({
        cash_register_id: register.id,
        type,
        amount,
        description,
        beneficiary: beneficiaryValue,
        family: familyValue,
      })

      if (error) throw error

      alert('Mouvement ajouté avec succès')
      setAmount(0)
      setDescription('')
      setBeneficiary('')
      setFamily('')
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

  const beneficiaryOptions = useMemo(() => {
    const values = new Set<string>()
    movements.forEach((movement) => {
      if (movement.beneficiary) {
        values.add(movement.beneficiary)
      }
    })
    return Array.from(values).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
  }, [movements])

  const familyOptions = useMemo(() => {
    const values = new Set<string>()
    movements.forEach((movement) => {
      if (movement.family) {
        values.add(movement.family)
      }
    })
    return Array.from(values).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
  }, [movements])

  const beneficiaryDatalistId = `beneficiary-options-${register.id}`
  const familyDatalistId = `family-options-${register.id}`

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-white/60 bg-white/80 p-5 shadow-[0_18px_40px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="msr msr-thin text-[18px] text-slate-600" aria-hidden="true">
              sync_alt
            </span>
            <h3 className="text-[14px] font-semibold text-slate-700">Mouvements de caisse</h3>
          </div>
          <span className="rounded-full border border-slate-200 px-3 py-1 text-[11px] text-slate-500 bg-white/80">
            {movements.length} mouvement{movements.length > 1 ? 's' : ''}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 text-[11px]">
          <div className="rounded-2xl border border-slate-100/80 bg-white/90 p-3 text-center">
            <p className="flex items-center gap-1 justify-center text-slate-500">
              <span className="msr msr-thin text-[14px] text-emerald-500" aria-hidden="true">
                call_made
              </span>
              Entrées
            </p>
            <p className="mt-1 text-[11px] font-semibold text-slate-700">
              +{formatFr(totalIn, 2)} DH
            </p>
          </div>
          <div className="rounded-2xl border border-slate-100/80 bg-white/90 p-3 text-center">
            <p className="flex items-center gap-1 justify-center text-slate-500">
              <span className="msr msr-thin text-[14px] text-rose-500" aria-hidden="true">
                call_received
              </span>
              Sorties
            </p>
            <p className="mt-1 text-[11px] font-semibold text-slate-700">
              -{formatFr(totalOut, 2)} DH
            </p>
          </div>
          <div className="rounded-2xl border border-slate-900/10 bg-slate-900/5 p-3 text-center">
            <p className="flex items-center gap-1 justify-center text-slate-600">
              <span className="msr msr-thin text-[14px]" aria-hidden="true">
                balance
              </span>
              Solde
            </p>
            <p className="mt-1 text-[11px] font-semibold text-slate-700">{formatFr(currentBalance, 2)} DH</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm(!showAddForm)}
          className={`mt-4 w-full rounded-2xl border px-4 py-2.5 text-[11px] font-semibold transition ${
            showAddForm
              ? 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              : 'border-transparent bg-[#0f4f92]/80 text-white shadow-sm hover:bg-[#0f4f92]/90'
          }`}
        >
          {showAddForm ? 'Annuler' : '+ Ajouter un mouvement'}
        </button>
      </div>

      {showAddForm && (
        <div className="rounded-3xl border border-white/60 bg-white/80 p-5 shadow-[0_18px_40px_rgba(15,23,42,0.08)] backdrop-blur space-y-3">
          <div>
            <div className="flex gap-8 flex-wrap justify-center mb-4">
              {(['in', 'out'] as const).map((option) => {
                const isActive = type === option
                const icon = option === 'in' ? 'call_made' : 'call_received'
                const label = option === 'in' ? 'Entrée' : 'Sortie'
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setType(option)}
                    className={`w-[105px] rounded-2xl border px-3 py-1 text-[11px] font-medium transition ${
                      isActive
                        ? 'border-transparent bg-[#0f4f92]/80 text-white shadow-sm hover:bg-[#0f4f92]/90'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center gap-1">
                      <span className="msr msr-thin text-[13px]" aria-hidden="true">
                        {icon}
                      </span>
                      {label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1 pl-2">
              Montant (DH)
            </label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1 pl-2">
              Bénéficiaire
            </label>
            <input
              type="text"
              value={beneficiary}
              onChange={(e) => setBeneficiary(e.target.value)}
              list={beneficiaryDatalistId}
              className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
              placeholder="Nom ou entité du bénéficiaire"
            />
            <datalist id={beneficiaryDatalistId}>
              {beneficiaryOptions.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1 pl-2">
              Famille / Catégorie
            </label>
            <input
              type="text"
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              list={familyDatalistId}
              className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
              placeholder="Famille (ex: Fournisseurs, Charges fixes...)"
            />
            <datalist id={familyDatalistId}>
              {familyOptions.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-700 block mb-1 pl-2">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-[12px] text-slate-700 outline-none transition focus:border-slate-900/30 focus:ring-2 focus:ring-slate-900/10"
              placeholder="Ex: Dépôt banque, Achat fournitures..."
            />
          </div>

          <button
            type="button"
            disabled={isProcessing || amount <= 0 || !description.trim()}
            onClick={handleAddMovement}
            className="w-full rounded-2xl bg-slate-900 py-2.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Enregistrer
          </button>
        </div>
      )}

      <div className="space-y-2 max-h-[300px] overflow-y-auto">
        {movements.length === 0 ? (
          <p className="text-[11px] text-slate-500 text-center py-4">Aucun mouvement pour le moment</p>
        ) : (
          movements.map((movement) => {
            const amountColor =
              movement.type === 'out' ? 'text-rose-600' : movement.type === 'sale' ? 'text-indigo-600' : 'text-emerald-600'

            const typeIcon =
              movement.type === 'sale' ? 'payments' : movement.type === 'in' ? 'trending_up' : 'trending_down'

            const typeLabel = movement.type === 'sale' ? 'Vente' : movement.type === 'in' ? 'Entrée' : 'Sortie'

            return (
              <div
                key={movement.id}
                className="rounded-2xl border border-white/60 bg-white/80 p-3 shadow-[0_12px_32px_rgba(15,23,42,0.08)]"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-medium text-slate-700">{movement.description}</span>
                  <span className={`text-[12px] font-semibold ${amountColor}`}>
                    {movement.type === 'out' ? '-' : '+'}
                    {formatFr(movement.amount || 0, 2)} DH
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2 py-0.5 text-slate-600">
                    <span className="msr msr-thin text-[11px]" aria-hidden="true">
                      {typeIcon}
                    </span>
                    {typeLabel}
                  </span>
                  {movement.beneficiary && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2 py-0.5 text-slate-600">
                      <span className="msr msr-thin text-[11px]" aria-hidden="true">
                        person
                      </span>
                      {movement.beneficiary}
                    </span>
                  )}
                  {movement.family && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2 py-0.5 text-slate-600">
                      <span className="msr msr-thin text-[11px]" aria-hidden="true">
                        category
                      </span>
                      {movement.family}
                    </span>
                  )}
                  <span>{new Date(movement.created_at).toLocaleString('fr-FR')}</span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
