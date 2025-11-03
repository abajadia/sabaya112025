import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
import { join } from 'path'

// Charger les variables d'environnement
config({ path: join(process.cwd(), '.env.local') })

const supabaseUrl = process.env.VITE_SUPABASE_URL
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ Variables d\'environnement Supabase manquantes')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, supabaseAnonKey)

async function syncAndInitStocks() {
  console.log('🚀 Synchronisation et initialisation des stocks...\n')

  try {
    // 1. Récupérer tous les produits
    const { data: products, error: productsError } = await supabase
      .from('products')
      .select('id, name, category, price, stock_alerts')

    if (productsError) {
      console.error('❌ Erreur lors de la récupération des produits:', productsError)
      return
    }

    console.log(`📦 ${products.length} produits trouvés\n`)

    // 2. Récupérer tous les arrivages validés
    const { data: arrivals, error: arrivalsError } = await supabase
      .from('inventory_arrivals')
      .select('product_id, depot_quantities, unit_cost, arrival_type, arrival_stage')
      .or('arrival_type.eq.return,and(arrival_type.eq.order,arrival_stage.eq.validated)')

    if (arrivalsError) {
      console.error('❌ Erreur lors de la récupération des arrivages:', arrivalsError)
      return
    }

    console.log(`📥 ${arrivals?.length || 0} arrivages trouvés\n`)

    // 3. Calculer les stocks par produit
    const stockByProduct = new Map<string, {
      depotQuantities: Record<string, number>
      totalCost: number
      totalQty: number
    }>()

    for (const arrival of arrivals || []) {
      if (!arrival.product_id || !arrival.depot_quantities) continue

      const productId = arrival.product_id
      const depotQtys = arrival.depot_quantities as Record<string, number>
      const unitCost = arrival.unit_cost || 0

      if (!stockByProduct.has(productId)) {
        stockByProduct.set(productId, {
          depotQuantities: {},
          totalCost: 0,
          totalQty: 0
        })
      }

      const stock = stockByProduct.get(productId)!

      // Ajouter les quantités par dépôt
      for (const [depot, qty] of Object.entries(depotQtys)) {
        const quantity = Number(qty) || 0
        if (quantity > 0) {
          stock.depotQuantities[depot] = (stock.depotQuantities[depot] || 0) + quantity
          stock.totalQty += quantity
          stock.totalCost += quantity * unitCost
        }
      }
    }

    console.log(`📊 ${stockByProduct.size} produits avec stock calculé\n`)

    // 4. Préparer les données pour inventory_stock
    const stockEntries = []

    for (const product of products) {
      const stock = stockByProduct.get(product.id)
      const depotQuantities = stock?.depotQuantities || {}
      const totalQty = stock?.totalQty || 0
      const avgUnitCost = totalQty > 0 ? (stock!.totalCost / totalQty) : 0

      stockEntries.push({
        product_id: product.id,
        product_name: product.name,
        product_category: product.category,
        sale_price: product.price || null,
        depot_quantities: depotQuantities,
        depot_alerts: product.stock_alerts || {},
        total_quantity: totalQty,
        unit_cost: avgUnitCost,
        total_cost: stock?.totalCost || 0,
        updated_at: new Date().toISOString()
      })
    }

    console.log(`💾 Insertion de ${stockEntries.length} entrées dans inventory_stock...\n`)

    // 5. Vider la table inventory_stock
    const { error: deleteError } = await supabase
      .from('inventory_stock')
      .delete()
      .neq('product_id', '00000000-0000-0000-0000-000000000000') // Delete all

    if (deleteError) {
      console.error('⚠️  Erreur lors du vidage:', deleteError)
    }

    // 6. Insérer tous les stocks
    const { data: insertedData, error: insertError } = await supabase
      .from('inventory_stock')
      .insert(stockEntries)
      .select()

    if (insertError) {
      console.error('❌ Erreur lors de l\'insertion:', insertError)
      return
    }

    console.log(`✅ ${insertedData?.length || 0} entrées insérées avec succès!\n`)

    // 7. Statistiques
    const { data: stats } = await supabase
      .from('inventory_stock')
      .select('product_name, depot_quantities, depot_alerts, total_quantity, sale_price')
      .order('total_quantity', { ascending: false })
      .limit(10)

    console.log('📊 Top 10 produits par stock:')
    console.table(stats?.map(s => ({
      Produit: s.product_name,
      'Total Stock': s.total_quantity,
      'Dépôts': Object.keys(s.depot_quantities || {}).join(', '),
      'Prix': s.sale_price ? `${s.sale_price} DH` : '-'
    })))

    // Produits sans stock
    const { count: zeroStockCount } = await supabase
      .from('inventory_stock')
      .select('*', { count: 'exact', head: true })
      .eq('total_quantity', 0)

    console.log(`\n📦 Produits avec stock = 0: ${zeroStockCount || 0}`)
    console.log(`📦 Produits avec stock > 0: ${(insertedData?.length || 0) - (zeroStockCount || 0)}`)

    // Liste des dépôts
    const depots = new Set<string>()
    insertedData?.forEach(item => {
      if (item.depot_quantities) {
        Object.keys(item.depot_quantities).forEach(depot => depots.add(depot))
      }
    })

    console.log(`\n🏪 Dépôts trouvés: ${Array.from(depots).join(', ')}`)

  } catch (error) {
    console.error('❌ Erreur:', error)
  }
}

syncAndInitStocks()
