#!/usr/bin/env node
/**
 * Dumps legacy/public tables via Supabase REST API (service role key) into NDJSON files.
 * Usage: node scripts/backup-legacy.mjs [outputDir]
 */
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'

dotenv.config({ path: '.env.mcp' })

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_KEY

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.mcp')
  process.exit(1)
}

const DEFAULT_DIR = path.join(
  'supabase',
  'backups',
  new Date().toISOString().slice(0, 10),
  'postgrest'
)
const OUTPUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(DEFAULT_DIR)

const TABLES = [
  'admin_roles',
  'team_members',
  'contacts',
  'contact_balances',
  'products',
  'product_suppliers',
  'product_aliases',
  'packs',
  'pack_items',
  'wallpapers',
  'inventory_stock',
  'inventory_transfers',
  'stock_movements',
  'stock_movement_lines',
  'consignment_allocations',
  'consignment_buffers',
  'consignment_loans',
  'consignment_inventory_lines',
  'consignment_payments',
  'sales',
  'sales_shopify_casa',
  'sales_shopify_tetouan',
  'cash_movements',
  'shopify_shipments',
  'shopify_sync_logs',
  'shopify_sync_states',
]

const PAGE_SIZE = Number(process.env.BACKUP_PAGE_SIZE ?? 1000)

async function dumpTable(client, tableName) {
  const targetPath = path.join(OUTPUT_DIR, `${tableName}.jsonl`)
  const stream = createWriteStream(targetPath, { encoding: 'utf8' })
  let from = 0
  let total = 0

  try {
    while (true) {
      const to = from + PAGE_SIZE - 1
      const { data, error } = await client.from(tableName).select('*').range(from, to)
      if (error) {
        throw error
      }
      if (!data || data.length === 0) {
        break
      }
      for (const row of data) {
        stream.write(JSON.stringify(row) + '\n')
      }
      total += data.length
      if (data.length < PAGE_SIZE) {
        break
      }
      from += PAGE_SIZE
    }
    stream.end()
    console.log(`[backup] ${tableName}: ${total} lignes sauvegardées (${targetPath})`)
    return { tableName, total }
  } catch (error) {
    stream.end()
    await rm(targetPath, { force: true })
    throw error
  }
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true })
  const client = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
    global: { headers: { Prefer: 'count=exact' } },
  })

  const summary = []

  for (const table of TABLES) {
    try {
      const result = await dumpTable(client, table)
      summary.push({ table: table, rows: result.total })
    } catch (error) {
      console.error(`[backup] ${table}: erreur`, error.message ?? error)
      summary.push({ table: table, error: error.message ?? String(error) })
    }
  }

  console.log('\n=== Résumé backup ===')
  for (const item of summary) {
    if (item.error) {
      console.log(`- ${item.table}: ERREUR (${item.error})`)
    } else {
      console.log(`- ${item.table}: ${item.rows} lignes exportées`)
    }
  }
}

main().catch((error) => {
  console.error('[backup] échec global', error)
  process.exit(1)
})
