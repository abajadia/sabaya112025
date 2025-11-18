const ARRIVALS_COUNT = 'select count(*)::int as total from inventory_arrivals'
const TRANSFERS_COUNT = 'select count(*)::int as total from inventory_transfers'
const ARRIVAL_SAMPLE = 'select id, reference, supplier, raw_lines->>0 as sample_line from inventory_arrivals order by created_at desc limit 3'

export async function migrateInventory({ source, dryRun }) {
  console.log('\n[inventory] préparation des arrivages et mouvements...')
  const [{ rows: arrivals }, { rows: transfers }] = await Promise.all([
    source.query(ARRIVALS_COUNT),
    source.query(TRANSFERS_COUNT),
  ])
  console.log(`→ ${arrivals[0]?.total ?? 0} arrivages à transformer en inbound_shipments`)
  console.log(`→ ${transfers[0]?.total ?? 0} transferts/ajustements à convertir en stock_movements`)

  const { rows: sampleArrivals } = await source.query(ARRIVAL_SAMPLE)
  console.table(sampleArrivals)

  if (dryRun) {
    console.log('[inventory] dry-run: validation du mapping uniquement.')
    return
  }

  console.log('[inventory] TODO: écrire les scripts INSERT ... ON CONFLICT pour inbound_shipments/inbound_lines/stock_movements/stock_levels')
}
