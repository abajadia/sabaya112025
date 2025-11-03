import { useEffect, useState } from 'react'
import type { Contact, Product } from '@/shared/pos/types'
import { ContactSelector } from './ContactSelector'
import { supabase } from '@/shared/supabase/client'
import { formatFr } from '@/shared/utils/number'

type ProductWithStock = Product & {
  expectedStock: number
  actualStock: number
  soldQuantity: number
}

export function ConsignationPOS() {
  const [selectedPartner, setSelectedPartner] = useState<Contact | null>(null)
  const [products, setProducts] = useState<ProductWithStock[]>([])
  const [loading, setLoading] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)

  useEffect(() => {
    async function fetchProducts() {
      if (!selectedPartner) {
        setProducts([])
        return
      }

      setLoading(true)
      try {
        const { data: productsData, error: productsError } = await supabase
          .from('products')
          .select('*')
          .order('name')

        if (productsError) throw productsError

        const { data: stockData, error: stockError } = await supabase
          .from('inventory_stock')
          .select('*')

        if (stockError) throw stockError

        const productsWithStock = (productsData || []).map((product) => {
          const stockRecord = stockData?.find((s) => s.product_id === product.id)
          const expectedStock = (stockRecord?.depot_quantities as any)?.['consignations'] || 0

          return {
            ...product,
            stock: stockRecord
              ? {
                  total: stockRecord.total_quantity || 0,
                  depots: stockRecord.depot_quantities || {},
                }
              : undefined,
            expectedStock,
            actualStock: 0,
            soldQuantity: 0,
          }
        })

        setProducts(productsWithStock)
      } catch (error) {
        console.error('Error fetching products:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchProducts()
  }, [selectedPartner])

  function handleActualStockChange(productId: string, value: number) {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id === productId) {
          const actualStock = Math.max(0, value)
          const soldQuantity = Math.max(0, p.expectedStock - actualStock)
          return { ...p, actualStock, soldQuantity }
        }
        return p
      })
    )
  }

  async function handleSubmitDeclaration() {
    if (!selectedPartner) {
      alert('Veuillez sélectionner un partenaire')
      return
    }

    const soldProducts = products.filter((p) => p.soldQuantity > 0)

    if (soldProducts.length === 0) {
      alert('Aucune vente à déclarer')
      return
    }

    setIsProcessing(true)

    try {
      const subtotal = soldProducts.reduce((sum, p) => sum + (p.price || 0) * p.soldQuantity, 0)

      // Create sale
      const { data: sale, error: saleError } = await supabase
        .from('sales')
        .insert({
          depot_id: 'consignations',
          contact_id: selectedPartner.id,
          subtotal_amount: subtotal,
          discount_amount: 0,
          total_amount: subtotal,
          payment_method: null,
          notes: 'Déclaration de vente en consignation',
          sale_date: new Date().toISOString(),
        })
        .select()
        .single()

      if (saleError) throw saleError

      // Create sale lines
      const saleLines = soldProducts.map((p) => ({
        sale_id: sale.id,
        product_id: p.id,
        product_name: p.name,
        quantity: p.soldQuantity,
        unit_price: p.price || 0,
        total_price: (p.price || 0) * p.soldQuantity,
      }))

      const { error: linesError } = await supabase.from('sale_lines').insert(saleLines)

      if (linesError) throw linesError

      alert(`Déclaration ${sale.sale_number} enregistrée avec succès!`)

      // Reset
      setProducts((prev) =>
        prev.map((p) => ({ ...p, actualStock: 0, soldQuantity: 0 }))
      )
      setSelectedPartner(null)
    } catch (error) {
      console.error('Error creating declaration:', error)
      alert('Erreur lors de l\'enregistrement de la déclaration')
    } finally {
      setIsProcessing(false)
    }
  }

  const totalSold = products.reduce((sum, p) => sum + p.soldQuantity, 0)
  const totalValue = products.reduce((sum, p) => sum + (p.price || 0) * p.soldQuantity, 0)

  return (
    <div className="space-y-6 h-full">
      <ContactSelector
        category="Consignation"
        selectedContactId={selectedPartner?.id}
        onSelectContact={setSelectedPartner}
        required
      />

      {selectedPartner && (
        <>
          <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
            <h3 className="text-[13px] font-semibold text-blue-900 mb-2">📋 Déclaration d'inventaire</h3>
            <p className="text-[11px] text-blue-700">
              Saisissez le stock réel compté chez le partenaire. Les quantités vendues seront calculées
              automatiquement.
            </p>
          </div>

          {loading ? (
            <p className="text-[12px] text-slate-500 text-center py-8">Chargement des produits...</p>
          ) : (
            <div className="space-y-3">
              {products.map((product) => (
                <article
                  key={product.id}
                  className="rounded-2xl border border-white/60 bg-white/80 p-4 shadow-sm backdrop-blur"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-[13px] font-medium text-slate-800">{product.name}</p>
                      <p className="text-[11px] text-slate-500">Prix : {formatFr(product.price || 0, 2)} DH</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] font-medium text-slate-600 block mb-1">
                        Stock attendu
                      </label>
                      <div className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 flex items-center text-[12px] text-slate-700 font-medium">
                        {formatFr(product.expectedStock, 0)}
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-medium text-slate-600 block mb-1">
                        Stock réel compté
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={product.actualStock}
                        onChange={(e) => handleActualStockChange(product.id, Number(e.target.value))}
                        className="h-9 w-full rounded-xl border border-blue-200 bg-white px-3 text-[12px] text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] font-medium text-slate-600 block mb-1">
                        Quantité vendue
                      </label>
                      <div
                        className={`h-9 rounded-xl border px-3 flex items-center text-[12px] font-semibold ${
                          product.soldQuantity > 0
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      >
                        {formatFr(product.soldQuantity, 0)}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-white/60 bg-white/80 p-4 shadow-sm backdrop-blur">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-[13px] font-semibold text-slate-800">Récapitulatif</h4>
            </div>
            <div className="space-y-2 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Total articles vendus</span>
                <span className="font-semibold text-slate-800">{formatFr(totalSold, 0)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Valeur totale</span>
                <span className="font-semibold text-emerald-600">{formatFr(totalValue, 2)} DH</span>
              </div>
            </div>

            <button
              type="button"
              disabled={totalSold === 0 || isProcessing}
              onClick={handleSubmitDeclaration}
              className="mt-4 w-full rounded-full bg-gradient-to-r from-emerald-400 via-emerald-500 to-emerald-500 py-3 text-[12px] font-semibold text-white shadow-[0_12px_24px_-18px_rgba(16,185,129,0.9)] transition hover:from-emerald-500 hover:via-emerald-500 hover:to-emerald-600 disabled:cursor-not-allowed disabled:brightness-90"
            >
              Enregistrer la déclaration
            </button>
          </div>
        </>
      )}
    </div>
  )
}
