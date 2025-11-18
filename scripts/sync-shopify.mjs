#!/usr/bin/env node

import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { config as loadEnv } from 'dotenv'

const ROOT = process.cwd()
const ENV_FILES = ['.env.shopify', '.env.mcp', '.env.local', '.env']
for (const file of ENV_FILES) {
  const fullPath = path.resolve(ROOT, file)
  if (fs.existsSync(fullPath)) {
    loadEnv({ path: fullPath, override: false })
  }
}

const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
const missing = REQUIRED_ENV.filter((key) => !process.env[key])
if (missing.length) {
  console.error(`❌ Missing environment variables: ${missing.join(', ')}`)
  process.exit(1)
}

const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const SHOPIFY_DEFAULT_DEPOT = process.env.SHOPIFY_DEFAULT_DEPOT || 'shopifyCasa'

function parseArgs(argv) {
  const options = { since: null, limit: 250, loop: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    switch (arg) {
      case '--depot':
      case '-d':
        options.depot = argv[++i]
        break
      case '--since':
      case '-s':
        options.since = argv[++i]
        break
      case '--limit':
      case '-l':
        options.limit = Number(argv[++i]) || 250
        break
      case '--loop':
        options.loop = true
        break
      case '--help':
      case '-h':
        printHelp()
        process.exit(0)
      default:
        console.warn(`Unknown argument: ${arg}`)
    }
  }
  return options
}

function printHelp() {
  console.log(`Usage: npm run sync:shopify -- [options]\n\nOptions:\n  -d, --depot <id>    Depot cible (shopifyCasa ou shopifyTetouan)\n  -s, --since <iso>   Date ISO de départ\n  -l, --limit <n>     Nombre max de commandes par exécution (defaut 250)\n      --loop          Relance automatiquement jusqu'à ne plus avoir d'ordres\n  -h, --help          Affiche cette aide\n`)
}

const args = parseArgs(process.argv.slice(2))
const depotId = (args.depot || SHOPIFY_DEFAULT_DEPOT).trim()
const limit = Math.min(Math.max(args.limit || 250, 1), 250)
let since = args.since || null

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function runSync(passSince) {
  const payload = { depotId, since: passSince, limit }
  console.log(`→ Shopify sync (depot=${depotId}, since=${passSince || 'auto'}, limit=${limit})`)
  const functionName = depotId === 'shopifyTetouan' ? 'shopify-sync-tetouan' : 'shopify-sync-casa'
  const { data, error } = await supabase.functions.invoke(functionName, {
    body: payload,
  })
  if (error) {
    console.error('❌ Sync failed', error)
    process.exit(1)
  }
  const stats = data?.stats || {}
  console.log(
    `✓ ${stats.salesPrepared || 0} ventes, ${stats.lineItemsPrepared || 0} lignes, ${stats.shipmentsPrepared || 0} shipments (since=${stats.since || 'n/a'})`,
  )
  if (data?.unmatchedLines?.length) {
    console.log(`⚠️ ${data.unmatchedLines.length} lignes non appariées (voir logs Supabase)`)
  }
  return stats.lastOrderCreatedAt ?? null
}

;(async () => {
  let iterations = 0
  let nextSince = since
  do {
    const lastOrder = await runSync(nextSince)
    iterations += 1
    if (!args.loop || !lastOrder || lastOrder === nextSince) {
      break
    }
    nextSince = lastOrder
    console.log(`↻ Relance avec since=${nextSince}`)
  } while (iterations < 50)

  console.log('✅ Synchronisation terminée')
})().catch((err) => {
  console.error('❌ Unexpected error', err)
  process.exit(1)
})
