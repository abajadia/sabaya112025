#!/usr/bin/env node
// Initialize Supabase schema for Sabaya catalogue.
// Reads supabase/bootstrap.sql and executes it against the project using either
// the project REST API (pg-meta) or the management API with a personal access
// token. Requires .env.mcp to provide SUPABASE_ACCESS_TOKEN, SUPABASE_KEY, and
// SUPABASE_PROJECT_ID (or SUPABASE_URL).

import 'dotenv/config'
import fs from 'node:fs'
import { Client } from 'pg'

const accessToken = process.env.SUPABASE_ACCESS_TOKEN
const serviceRole = process.env.SUPABASE_KEY
const projectId = process.env.SUPABASE_PROJECT_ID || (process.env.SUPABASE_URL?.match(/^https:\/\/([^.]+)\./)?.[1] ?? '')
const directDbUrl = process.env.SUPABASE_DB_URL || process.env.SUPABASE_DB_CONNECTION

if (!accessToken || !serviceRole || !projectId) {
  console.error('Missing env. Need SUPABASE_ACCESS_TOKEN, SUPABASE_KEY, and either SUPABASE_PROJECT_ID or SUPABASE_URL.')
  process.exit(1)
}

const MANAGEMENT_API_URL = 'https://api.supabase.com/v1'
const PROJECT_BASE = process.env.SUPABASE_URL?.replace(/\/$/, '')

const sql = fs.readFileSync('supabase/bootstrap.sql', 'utf8')

async function runSql(query) {
  if (directDbUrl) {
    const client = new Client({
      connectionString: directDbUrl,
      ssl: { rejectUnauthorized: false },
    })
    await client.connect()
    try {
      await client.query(query)
    } finally {
      await client.end()
    }
    return { message: 'applied via direct connection' }
  }

  if (PROJECT_BASE) {
    const res = await fetch(`${PROJECT_BASE}/postgres/v1/query`, {
      method: 'POST',
      headers: {
        apikey: serviceRole,
        Authorization: `Bearer ${serviceRole}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    })
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      return data
    }
    const t = await res.text()
    console.warn('pg-meta query failed:', res.status, res.statusText, t)
  }

  const payload = { query }
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
  let res = await fetch(`${MANAGEMENT_API_URL}/projects/${projectId}/db/psql`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const text = await res.text()
    console.warn('psql endpoint response:', res.status, res.statusText, text)
    if (res.status !== 404) {
      throw new Error(`Automatic SQL execution failed (${res.status} ${res.statusText}).`)
    }
    res = await fetch(`${MANAGEMENT_API_URL}/projects/${projectId}/db/query`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      const fallbackText = await res.text()
      fs.mkdirSync('supabase', { recursive: true })
      fs.writeFileSync('supabase/bootstrap.sql', query)
      throw new Error(`Automatic SQL execution failed (${res.status} ${res.statusText}).\n${fallbackText}\nSaved the SQL to supabase/bootstrap.sql. Open Supabase → SQL Editor and run it manually.`)
    }
  }

  const data = await res.json().catch(() => ({}))
  return data
}

;(async () => {
  console.log('Project:', projectId)
  console.log('Resetting schema from supabase/bootstrap.sql...')
  const out = await runSql(sql)
  console.log('Done:', out?.message ?? 'ok')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
