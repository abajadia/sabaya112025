import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
import { readFileSync } from 'fs'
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

async function initZeroStock() {
  console.log('🚀 Initialisation du stock à zéro pour les produits sans arrivages...\n')

  try {
    // Lire le script SQL
    const sqlPath = join(process.cwd(), 'supabase', 'init_zero_stock.sql')
    const sql = readFileSync(sqlPath, 'utf-8')

    // Extraire uniquement la requête INSERT (sans les SELECT de vérification)
    const insertQuery = sql
      .split('-- Afficher le résultat')[0]
      .split('INSERT INTO')[1]
      .trim()

    const fullQuery = 'INSERT INTO ' + insertQuery

    // Exécuter via RPC ou directement
    const { data: products, error: productsError } = await supabase
      .from('products')
      .select('id, name, category, price, stock_alerts')

    if (productsError) {
      console.error('❌ Erreur lors de la récupération des produits:', productsError)
      return
    }

    console.log(`📦 ${products.length} produits trouvés dans le catalogue\n`)

    // Récupérer les produits déjà dans inventory_stock
    const { data: existingStock } = await supabase
      .from('inventory_stock')
      .select('product_id, depot_id')
      .eq('depot_id', 'default')

    const existingProductIds = new Set(existingStock?.map(s => s.product_id) || [])

    // Filtrer les produits qui n'ont pas de stock
    const productsToInit = products.filter(p => !existingProductIds.has(p.id))

    console.log(`🔍 ${productsToInit.length} produits sans stock à initialiser\n`)

    if (productsToInit.length === 0) {
      console.log('✅ Tous les produits ont déjà un stock initialisé!')
      return
    }

    // Préparer les données à insérer
    const stockEntries = productsToInit.map(p => ({
      product_id: p.id,
      depot_id: 'default',
      quantity: 0,
      unit_cost: 0,
      total_cost: 0,
      stock_alert: p.stock_alerts?.['default'] || null,
      sale_price: p.price || null,
      product_name: p.name,
      product_category: p.category,
      updated_at: new Date().toISOString()
    }))

    // Insérer en batch
    const { data, error } = await supabase
      .from('inventory_stock')
      .insert(stockEntries)
      .select()

    if (error) {
      console.error('❌ Erreur lors de l\'insertion:', error)
      return
    }

    console.log(`✅ ${data?.length || 0} produits initialisés avec succès!\n`)

    // Vérification finale
    const { data: zeroStockProducts } = await supabase
      .from('inventory_stock')
      .select('product_name, depot_id, quantity, stock_alert, sale_price')
      .eq('quantity', 0)
      .eq('depot_id', 'default')
      .order('product_name')

    console.log('📊 Produits avec stock = 0:')
    console.table(zeroStockProducts?.slice(0, 10))

    if (zeroStockProducts && zeroStockProducts.length > 10) {
      console.log(`... et ${zeroStockProducts.length - 10} autres produits`)
    }

  } catch (error) {
    console.error('❌ Erreur:', error)
  }
}

initZeroStock()
