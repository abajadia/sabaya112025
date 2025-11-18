const ALLOCATIONS_COUNT = 'select count(*)::int as total from consignment_allocations'
const SAMPLE_ALLOCATIONS = 'select id, partner_name, depot, product_sku, assigned_quantity from consignment_allocations limit 5'

export async function migrateConsignment({ source, dryRun }) {
  console.log('\n[consignation] migration des buffers + inventaires...')
  const { rows: allocations } = await source.query(ALLOCATIONS_COUNT)
  console.log(`→ ${allocations[0]?.total ?? 0} allocations consignation à transformer`)

  const { rows: sample } = await source.query(SAMPLE_ALLOCATIONS)
  console.table(sample)

  if (dryRun) {
    console.log('[consignation] dry-run: je prépare juste les consignment_buffers/loans payloads.')
    return
  }

  console.log('[consignation] TODO: implémenter consignment_buffers, consignment_loans, consignment_inventories et consignment_payments')
}
