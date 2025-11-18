const SALES_COUNT = "select count(*)::int as total from sales"
const SALES_SAMPLE = "select id, depot, total, payment_mode, created_at from sales order by created_at desc limit 5"

export async function migratePos({ source, dryRun }) {
  console.log('\n[pos] migration des ventes & sessions...')
  const { rows: salesCount } = await source.query(SALES_COUNT)
  console.log(`→ ${salesCount[0]?.total ?? 0} ventes à convertir en pos_sessions/pos_carts/pos_payments`)

  const { rows: sample } = await source.query(SALES_SAMPLE)
  console.table(sample)

  if (dryRun) {
    console.log('[pos] dry-run: aucun write, juste un aperçu des données brutes.')
    return
  }

  console.log('[pos] TODO: implémenter la création des pos_sessions synthétiques + log_stock_movement pour chaque vente')
}
