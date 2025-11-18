const INVOICE_SOURCE_COUNT = 'select count(*)::int as total from invoices'
const INVOICE_SAMPLE = 'select id, invoice_number, status, total from invoices order by created_at desc limit 5'

export async function migrateInvoices({ source, dryRun }) {
  console.log('\n[factures] migration des factures + paiements...')
  const { rows: countRows } = await source.query(INVOICE_SOURCE_COUNT)
  console.log(`→ ${countRows[0]?.total ?? 0} factures legacy`)

  const { rows: sample } = await source.query(INVOICE_SAMPLE)
  console.table(sample)

  if (dryRun) {
    console.log('[factures] dry-run: on documente juste la structure des données actuelles.')
    return
  }

  console.log('[factures] TODO: implémenter invoices, invoice_clients, invoice_lines, invoice_payments, invoice_status_history')
}
