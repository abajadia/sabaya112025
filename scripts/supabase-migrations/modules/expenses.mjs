const EXPENSES_COUNT = 'select count(*)::int as total from expenses'
const EXPENSES_SAMPLE = 'select id, title, supplier, amount, cadence_period from expenses order by created_at desc limit 5'

export async function migrateExpenses({ source, dryRun }) {
  console.log('\n[achats] migration des budgets + dépenses...')
  const { rows: countRows } = await source.query(EXPENSES_COUNT)
  console.log(`→ ${countRows[0]?.total ?? 0} dépenses à transformer`)

  const { rows: sample } = await source.query(EXPENSES_SAMPLE)
  console.table(sample)

  if (dryRun) {
    console.log('[achats] dry-run: préparation des mappings expense_families/expenses seulement.')
    return
  }

  console.log('[achats] TODO: implémenter les insert/update vers expense_families, expense_budget_lines, expenses, expense_attachments')
}
