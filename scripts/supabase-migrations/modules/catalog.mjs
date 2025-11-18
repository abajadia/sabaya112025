const PRODUCT_PREVIEW = 'select id, name, sku, category, supplier, price from products order by created_at desc limit 5'
const PACK_PREVIEW = 'select id, name, price, items from packs order by created_at desc limit 5'

export async function migrateCatalog({ source, dryRun }) {
  console.log('\n[catalogue] inventaire des produits et packs...')
  const [{ rows: productRows }, { rows: packRows }] = await Promise.all([
    source.query('select count(*)::int as total from products'),
    source.query('select count(*)::int as total from packs'),
  ])
  console.log(`→ ${productRows[0]?.total ?? 0} produits à migrer`)
  console.log(`→ ${packRows[0]?.total ?? 0} packs à migrer`)

  const previewProducts = await source.query(PRODUCT_PREVIEW)
  console.table(previewProducts.rows)
  const previewPacks = await source.query(PACK_PREVIEW)
  console.table(previewPacks.rows)

  if (dryRun) {
    console.log('[catalogue] mode dry-run: aucun write vers la nouvelle base.')
    return
  }

  console.log('[catalogue] TODO: implémenter les upserts products/product_suppliers/product_aliases + packs/pack_items')
}
