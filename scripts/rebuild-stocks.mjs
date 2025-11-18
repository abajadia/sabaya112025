#!/usr/bin/env node

import { createClient } from '@supabase/supabase-js'
import path from 'node:path'
import fs from 'node:fs'
import process from 'node:process'
import { config as loadEnv } from 'dotenv'

const ROOT = process.cwd()
const ENV_FILES = ['.env.mcp', '.env.local', '.env']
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

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

;(async () => {
  console.log('→ Rebuild stock movements & inventory snapshots')
  const { error } = await supabase.rpc('rebuild_stock_movements')
  if (error) {
    console.error('❌ Rebuild failed:', error)
    process.exit(1)
  }
  console.log('→ Refreshing inventory_stock from ledger')
  const { error: refreshError } = await supabase.rpc('refresh_inventory_stock')
  if (refreshError) {
    console.error('❌ Inventory refresh failed:', refreshError)
    process.exit(1)
  }
  console.log('✅ Stocks rebuilt and inventory refreshed')
})().catch((err) => {
  console.error('❌ Unexpected error:', err)
  process.exit(1)
})
