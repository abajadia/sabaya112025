import 'dotenv/config'
import { Pool } from 'pg'

const SOURCE_URL = process.env.LEGACY_DATABASE_URL
const TARGET_URL = process.env.SUPABASE_DB_URL

function createPool(connectionString) {
  return new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
  })
}

export function assertConnections({ dryRun } = {}) {
  if (!SOURCE_URL) {
    throw new Error('LEGACY_DATABASE_URL is required to read the legacy data.')
  }
  if (!TARGET_URL && !dryRun) {
    throw new Error('SUPABASE_DB_URL is required for writes. Pass --dry-run to only inspect the legacy data.')
  }
}

export async function withClients(handler, { dryRun = false } = {}) {
  assertConnections({ dryRun })
  const source = createPool(SOURCE_URL)
  const target = TARGET_URL ? createPool(TARGET_URL) : null
  try {
    await handler({ source, target, dryRun })
  } finally {
    await source.end()
    if (target) {
      await target.end()
    }
  }
}
