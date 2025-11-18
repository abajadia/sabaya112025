#!/usr/bin/env node
import { withClients } from './lib/db.mjs'
import { migrateContacts } from './modules/contacts.mjs'
import { migrateCatalog } from './modules/catalog.mjs'
import { migrateInventory } from './modules/inventory.mjs'
import { migrateConsignment } from './modules/consignment.mjs'
import { migratePos } from './modules/pos.mjs'
import { migrateShopify } from './modules/shopify.mjs'
import { migrateExpenses } from './modules/expenses.mjs'
import { migrateInvoices } from './modules/invoices.mjs'
import { migrateAdmin } from './modules/admin.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const onlyArg = args.find((arg) => arg.startsWith('--only='))
const onlySet = onlyArg ? new Set(onlyArg.replace('--only=', '').split(',').map((name) => name.trim()).filter(Boolean)) : null

const tasks = [
  { name: 'contacts', run: migrateContacts },
  { name: 'catalog', run: migrateCatalog },
  { name: 'inventory', run: migrateInventory },
  { name: 'consignment', run: migrateConsignment },
  { name: 'pos', run: migratePos },
  { name: 'shopify', run: migrateShopify },
  { name: 'expenses', run: migrateExpenses },
  { name: 'invoices', run: migrateInvoices },
  { name: 'admin', run: migrateAdmin },
]

;(async () => {
  await withClients(async (ctx) => {
    for (const task of tasks) {
      if (onlySet && !onlySet.has(task.name)) {
        continue
      }
      try {
        await task.run(ctx)
      } catch (error) {
        console.error(`✗ ${task.name} failed:`, error.message)
        throw error
      }
    }
  }, { dryRun })
})().catch((error) => {
  console.error('Migration runner aborted.', error)
  process.exit(1)
})
