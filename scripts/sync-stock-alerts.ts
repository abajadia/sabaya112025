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

async function syncStockAlerts() {
  console.log('🚀 Synchronisation des alertes de stock...\n')

  try {
    // Récupérer tous les produits avec leurs alertes
    const { data: products, error: productsError } = await supabase
      .from('products')
      .select('id, name, category, price, stock_alerts')

    if (productsError) {
      console.error('❌ Erreur lors de la récupération des produits:', productsError)
      return
    }

    console.log(`📦 ${products.length} produits trouvés\n`)

    // Récupérer tous les stocks
    const { data: stocks, error: stocksError } = await supabase
      .from('inventory_stock')
      .select('product_id, depot_id, stock_alert')

    if (stocksError) {
      console.error('❌ Erreur lors de la récupération des stocks:', stocksError)
      return
    }

    console.log(`📊 ${stocks.length} entrées de stock trouvées\n`)

    // Préparer les mises à jour
    const updates = []
    let updatedCount = 0

    for (const stock of stocks) {
      const product = products.find(p => p.id === stock.product_id)
      if (!product) continue

      // Extraire l'alerte pour ce dépôt
      let newAlert: number | null = null
      if (product.stock_alerts && typeof product.stock_alerts === 'object') {
        const alertValue = (product.stock_alerts as Record<string, any>)[stock.depot_id]
        if (typeof alertValue === 'number') {
          newAlert = alertValue
        } else if (typeof alertValue === 'string' && !isNaN(Number(alertValue))) {
          newAlert = Number(alertValue)
        }
      }

      // Vérifier si mise à jour nécessaire
      if (stock.stock_alert !== newAlert) {
        updates.push({
          product_id: stock.product_id,
          depot_id: stock.depot_id,
          stock_alert: newAlert,
          sale_price: product.price || null,
          product_name: product.name,
          product_category: product.category
        })
        updatedCount++
      }
    }

    if (updates.length === 0) {
      console.log('✅ Toutes les alertes sont déjà synchronisées!')
      return
    }

    console.log(`🔄 Mise à jour de ${updates.length} entrées...\n`)

    // Mettre à jour par lot (upsert)
    for (const update of updates) {
      const { error } = await supabase
        .from('inventory_stock')
        .update({
          stock_alert: update.stock_alert,
          sale_price: update.sale_price,
          product_name: update.product_name,
          product_category: update.product_category,
          updated_at: new Date().toISOString()
        })
        .eq('product_id', update.product_id)
        .eq('depot_id', update.depot_id)

      if (error) {
        console.error(`❌ Erreur pour le produit ${update.product_name}:`, error)
      }
    }

    console.log(`✅ ${updatedCount} alertes synchronisées avec succès!\n`)

    // Vérification finale
    const { data: updatedStocks } = await supabase
      .from('inventory_stock')
      .select('product_name, depot_id, quantity, stock_alert, sale_price')
      .not('stock_alert', 'is', null)
      .order('product_name')
      .limit(10)

    console.log('📊 Exemples de produits avec alertes:')
    console.table(updatedStocks)

  } catch (error) {
    console.error('❌ Erreur:', error)
  }
}

syncStockAlerts()
