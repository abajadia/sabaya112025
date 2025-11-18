const SHIPMENTS_COUNT = 'select count(*)::int as total from shopify_shipments'
const SHIPMENTS_SAMPLE = 'select id, order_name, tracking_number, status from shopify_shipments order by created_at desc limit 5'

export async function migrateShopify({ source, dryRun }) {
  console.log('\n[shopify] migration des commandes/expéditions...')
  const { rows: countRows } = await source.query(SHIPMENTS_COUNT)
  console.log(`→ ${countRows[0]?.total ?? 0} expéditions Shopify`)

  const { rows: sample } = await source.query(SHIPMENTS_SAMPLE)
  console.table(sample)

  if (dryRun) {
    console.log('[shopify] dry-run uniquement: mapping en cours (aucun write).')
    return
  }

  console.log('[shopify] TODO: implémenter shopify_orders, shopify_order_lines, shopify_shipments, shopify_sync_logs')
}
