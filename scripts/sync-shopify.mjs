#!/usr/bin/env node

/**
 * Synchronise Shopify Admin data into Supabase.
 * - Products -> public.products
 * - Orders    -> public.sales + public.sale_lines
 * - Shipping  -> public.shopify_shipments
 *
 * Required environment variables (see .env.shopify.example):
 *   SHOPIFY_SHOP_DOMAIN, SHOPIFY_ACCESS_TOKEN, SHOPIFY_API_VERSION (optional)
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Optional:
 *   SHOPIFY_DEFAULT_DEPOT (defaults to shopifyCasa)
 */

import { createClient } from '@supabase/supabase-js'
import crypto from 'node:crypto'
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

const REQUIRED_ENV = ['SHOPIFY_SHOP_DOMAIN', 'SHOPIFY_ACCESS_TOKEN']
const missing = REQUIRED_ENV.filter((key) => !process.env[key])
if (missing.length > 0) {
  console.error(`❌ Missing environment variables: ${missing.join(', ')}`)
  console.error('Provide them via .env.shopify (see .env.shopify.example).')
  process.exit(1)
}

const shopDomain = String(process.env.SHOPIFY_SHOP_DOMAIN)
  .replace(/^https?:\/\//, '')
  .replace(/\/$/, '')
const shopAccessToken = String(process.env.SHOPIFY_ACCESS_TOKEN)
const shopApiVersion = process.env.SHOPIFY_API_VERSION || '2025-10'
const defaultDepot = validateDepot(process.env.SHOPIFY_DEFAULT_DEPOT || 'shopifyCasa')

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const supabaseServiceRole =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.SUPABASE_SERVICE_KEY

if (!supabaseUrl || !supabaseServiceRole) {
  console.error('❌ Missing Supabase credentials. Provide SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
  process.exit(1)
}

const SUPABASE_CHUNK_SIZE = 100

const supabase = createClient(supabaseUrl, supabaseServiceRole, {
  auth: { autoRefreshToken: false, persistSession: false }
})

const shopBaseUrl = new URL(`https://${shopDomain}/admin/api/${shopApiVersion}/`)
const shopHeaders = {
  'X-Shopify-Access-Token': shopAccessToken,
  'Content-Type': 'application/json',
  Accept: 'application/json'
}

const STOCK_ALERT_TEMPLATE = {
  sabaya: 0,
  charifa: 0,
  consignations: 0,
  shopifyCasa: 0,
  shopifyTetouan: 0
}

// Mapping postal codes and aliases to Shopify local delivery zones.
// Update the patterns/aliases below if the shipping configuration changes in Shopify.
const SHIPPING_ZONE_RULES = [
  {
    name: 'Zone 1',
    patterns: ['20***', '27***', '29***'],
    aliases: ['zone 1', 'zone casablanca', 'casablanca', 'free delivery', 'free']
  },
  {
    name: 'Zone 1 tetouan',
    patterns: ['93000', '93020', '93030', '93040'],
    aliases: ['zone 1 tetouan', 'tetouan', 'tétouan', 'local delivery']
  },
  {
    name: 'Zone 2',
    patterns: [
      '90072',
      '93002',
      '93003',
      '93004',
      '93005',
      '93006',
      '93012',
      '93013',
      '93014',
      '93015',
      '93016',
      '93022',
      '93023',
      '93024',
      '93026',
      '93032',
      '93033',
      '93035',
      '93052',
      '93100',
      '93102',
      '93150',
      '93152',
      '93153',
      '93200',
      '93202',
      '93222',
      '93250',
      '93252',
      '10***',
      '11***',
      '12***',
      '13***',
      '14***',
      '15***',
      '22***',
      '23***',
      '24***',
      '25***',
      '26***',
      '28***',
      '30***',
      '40***',
      '43***',
      '44***',
      '46***',
      '50***',
      '80***',
      '83***',
      '85***',
      '86***',
      '90***',
      '92***'
    ],
    aliases: ['zone 2', 'morocco']
  },
  {
    name: 'Zone 3',
    patterns: ['16***', '31***', '32***', '33***', '34***', '35***', '36***', '41***', '42***', '52***', '54***', '60***', '62***', '63***', '64***', '65***', '51***', '91***', '94***'],
    aliases: ['zone 3']
  },
  {
    name: 'Zone 4',
    patterns: ['45***', '47***', '53***', '61***', '70***', '71***', '72***', '73***', '74***', '81***', '82***', '84***', '87***'],
    aliases: ['zone 4']
  }
]

const SHIPPING_ZONE_MATCHERS = SHIPPING_ZONE_RULES.map((rule) => ({
  name: rule.name,
  regexes: (rule.patterns || []).map(buildPostalCodeRegex)
}))

const SHIPPING_ZONE_ALIAS_ENTRIES = (() => {
  const entries = new Map()
  for (const rule of SHIPPING_ZONE_RULES) {
    registerZoneAlias(entries, rule.name, rule.name)
    for (const alias of rule.aliases || []) {
      registerZoneAlias(entries, alias, rule.name)
    }
  }
  return entries
})()

function registerZoneAlias(store, alias, zoneName) {
  const sanitized = sanitizeAlias(alias)
  if (!sanitized) return
  if (!store.has(sanitized)) {
    store.set(sanitized, zoneName)
  }
}

function sanitizeAlias(value) {
  if (!value) return ''
  return String(value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildPostalCodeRegex(pattern) {
  if (!pattern) return null
  const normalized = pattern.trim().replace(/\s+/g, '').toUpperCase()
  const wildcardCount = (normalized.match(/\*/g) || []).length
  const prefix = normalized.replace(/\*/g, '')
  if (wildcardCount > 0) {
    const digits = Math.max(normalized.length - prefix.length, 0)
    return new RegExp(`^${escapeRegExp(prefix)}\\d{${digits}}$`, 'i')
  }
  return new RegExp(`^${escapeRegExp(prefix)}$`, 'i')
}

function normalizePostalCode(value) {
  if (!value) return null
  const normalized = String(value).trim().toUpperCase()
  if (normalized.length === 0) return null
  const compact = normalized.replace(/[^A-Z0-9]/g, '')
  return compact.length > 0 ? compact : null
}

function collectPostalCodeCandidates(order) {
  const primary = []
  const fallbackText = []

  const pushValue = (list, value) => {
    if (value === undefined || value === null) return
    const str = String(value).trim()
    if (str.length === 0) return
    list.push(str)
  }

  const pushAddressFields = (address, options = { includeText: false }) => {
    if (!address) return
    pushValue(primary, address?.zip)
    pushValue(primary, address?.postal_code)
    pushValue(primary, address?.postal_code_prefix)
    pushValue(primary, address?.zip_code)
    if (options.includeText) {
      pushValue(fallbackText, address?.address1)
      pushValue(fallbackText, address?.address2)
      pushValue(fallbackText, address?.city)
      pushValue(fallbackText, address?.province)
      pushValue(fallbackText, address?.country)
    }
  }

  pushAddressFields(order?.shipping_address, { includeText: true })
  pushAddressFields(order?.billing_address, { includeText: true })

  pushAddressFields(order?.customer?.default_address, { includeText: true })
  if (Array.isArray(order?.customer?.addresses)) {
    for (const addr of order.customer.addresses) {
      pushAddressFields(addr, { includeText: true })
    }
  }

  for (const line of order?.shipping_lines || []) {
    pushAddressFields(line?.destination_location)
  }

  const normalized = []
  const seen = new Set()

  const addNormalized = (value) => {
    const normalizedValue = normalizePostalCode(value)
    if (!normalizedValue || normalizedValue.length < 3) return
    if (seen.has(normalizedValue)) return
    seen.add(normalizedValue)
    normalized.push(normalizedValue)
  }

  for (const candidate of primary) {
    addNormalized(candidate)
  }

  if (normalized.length > 0) return normalized

  for (const text of fallbackText) {
    const matches = text.match(/\d{3,}/g)
    if (matches) {
      matches.forEach(addNormalized)
    }
  }

  return normalized
}

function findZoneByPostalCode(postalCode) {
  if (!postalCode) return null
  for (const matcher of SHIPPING_ZONE_MATCHERS) {
    for (const regex of matcher.regexes) {
      if (regex && regex.test(postalCode)) {
        return matcher.name
      }
    }
  }
  return null
}

function findZoneByAlias(value) {
  if (!value) return null
  const sanitized = sanitizeAlias(value)
  if (!sanitized) return null
  if (SHIPPING_ZONE_ALIAS_ENTRIES.has(sanitized)) {
    return SHIPPING_ZONE_ALIAS_ENTRIES.get(sanitized)
  }
  for (const [aliasKey, zoneName] of SHIPPING_ZONE_ALIAS_ENTRIES.entries()) {
    if (sanitized.includes(aliasKey)) {
      return zoneName
    }
  }
  return null
}

const SHOPIFY_ORDER_START = process.env.SHOPIFY_ORDER_START_DATE || '2025-10-22'
let orderStartIso = ''
let orderStartEpoch = Number.NaN
try {
  const parsed = new Date(`${SHOPIFY_ORDER_START}T00:00:00Z`)
  if (!Number.isNaN(parsed.valueOf())) {
    orderStartIso = parsed.toISOString()
    orderStartEpoch = parsed.valueOf()
  }
} catch {
  orderStartIso = ''
  orderStartEpoch = Number.NaN
}

if (process.env.SHOPIFY_ORDER_START_DATE && !orderStartIso) {
  console.warn(
    `⚠️ SHOPIFY_ORDER_START_DATE="${process.env.SHOPIFY_ORDER_START_DATE}" could not be parsed. Ignoring date filter.`
  )
}

const STOP_WORDS = new Set([
  'de',
  'du',
  'la',
  'le',
  'les',
  'des',
  'au',
  'aux',
  'pour',
  'avec',
  'sur',
  'the',
  'and',
  'et',
  'un',
  'une',
  'en',
  'par'
])

function normalizeText(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function normalizeName(name) {
  return normalizeText(name).replace(/[^a-z0-9]+/g, ' ').trim()
}

function tokenizeName(name) {
  return normalizeName(name)
    .split(/\s+/)
    .filter((token) => token && !STOP_WORDS.has(token))
}

function selectPrimaryVariant(product) {
  if (!Array.isArray(product?.variants) || product.variants.length === 0) return {}
  return product.variants.find((variant) => variant?.barcode) ?? product.variants[0] ?? {}
}

function jaccardSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) return 0
  const setA = new Set(tokensA)
  const setB = new Set(tokensB)
  let intersection = 0
  for (const token of setA) {
    if (setB.has(token)) intersection += 1
  }
  const union = new Set([...tokensA, ...tokensB]).size
  return union === 0 ? 0 : intersection / union
}

function createProductMatcher(existingProducts) {
  const byId = new Map()
  const primaryNormalizedMap = new Map()
  const secondaryNormalizedMap = new Map()
  const candidates = new Map()

  function buildDetail(product) {
    const rawPrimary = (product?.shopify_name && product.shopify_name.trim().length > 0
      ? product.shopify_name
      : product?.name) || ''
    const primaryNormalized = normalizeName(rawPrimary)
    const primaryTokens = tokenizeName(rawPrimary)

    let secondaryNormalized = null
    let secondaryTokens = null
    if (product?.shopify_name && product.shopify_name.trim().length > 0) {
      const rawSecondary = product?.name || ''
      if (rawSecondary.trim().length > 0) {
        secondaryNormalized = normalizeName(rawSecondary)
        secondaryTokens = tokenizeName(rawSecondary)
      }
    }

    return { product, primaryNormalized, primaryTokens, secondaryNormalized, secondaryTokens }
  }

  function indexDetail(detail) {
    byId.set(detail.product.id, detail)
    if (detail.primaryNormalized) {
      primaryNormalizedMap.set(detail.primaryNormalized, detail)
    }
    if (detail.secondaryNormalized) {
      secondaryNormalizedMap.set(detail.secondaryNormalized, detail)
    }
    candidates.set(detail.product.id, detail)
  }

  for (const product of existingProducts) {
    indexDetail(buildDetail(product))
  }

  function registerOrUpdate(product) {
    const detail = buildDetail(product)
    const existing = byId.get(product.id)
    if (existing) {
      if (existing.primaryNormalized) {
        primaryNormalizedMap.delete(existing.primaryNormalized)
      }
      if (existing.secondaryNormalized) {
        secondaryNormalizedMap.delete(existing.secondaryNormalized)
      }
    }
    indexDetail(detail)
  }

  function findMatch(shopifyProduct) {
    const normalizedTitle = normalizeName(shopifyProduct?.title || '')
    if (normalizedTitle) {
      if (primaryNormalizedMap.has(normalizedTitle)) {
        return { product: primaryNormalizedMap.get(normalizedTitle).product, reason: 'shopify_name' }
      }
      if (secondaryNormalizedMap.has(normalizedTitle)) {
        return { product: secondaryNormalizedMap.get(normalizedTitle).product, reason: 'name' }
      }
    }

    const tokens = tokenizeName(shopifyProduct?.title || '')
    let bestDetail = null
    let bestScore = 0
    for (const detail of candidates.values()) {
      const primaryScore = jaccardSimilarity(tokens, detail.primaryTokens)
      const secondaryScore = detail.secondaryTokens ? jaccardSimilarity(tokens, detail.secondaryTokens) : 0
      const score = Math.max(primaryScore, secondaryScore)
      if (score > bestScore) {
        bestScore = score
        bestDetail = detail
      }
    }
    if (bestDetail && bestScore >= 0.6) {
      return { product: bestDetail.product, reason: 'similarity', score: bestScore }
    }
    return null
  }

  return { findMatch, registerOrUpdate }
}

function createPackMatcher(existingPacks) {
  const byId = new Map()
  const primaryNormalizedMap = new Map()
  const secondaryNormalizedMap = new Map()
  const candidates = new Map()

  function buildDetail(pack) {
    const primarySource =
      (pack?.shopify_name && pack.shopify_name.trim().length > 0 ? pack.shopify_name : pack?.name) || ''
    const primaryNormalized = normalizeName(primarySource)
    const primaryTokens = tokenizeName(primarySource)

    let secondaryNormalized = null
    let secondaryTokens = null
    if (pack?.shopify_name && pack.shopify_name.trim().length > 0) {
      const secondarySource = pack?.name || ''
      if (secondarySource.trim().length > 0) {
        secondaryNormalized = normalizeName(secondarySource)
        secondaryTokens = tokenizeName(secondarySource)
      }
    }

    return { pack, primaryNormalized, primaryTokens, secondaryNormalized, secondaryTokens }
  }

  function indexDetail(detail) {
    byId.set(detail.pack.id, detail)
    if (detail.primaryNormalized) {
      primaryNormalizedMap.set(detail.primaryNormalized, detail)
    }
    if (detail.secondaryNormalized) {
      secondaryNormalizedMap.set(detail.secondaryNormalized, detail)
    }
    candidates.set(detail.pack.id, detail)
  }

  for (const pack of existingPacks) {
    indexDetail(buildDetail(pack))
  }

  function registerOrUpdate(pack) {
    const detail = buildDetail(pack)
    const existing = byId.get(pack.id)
    if (existing) {
      if (existing.primaryNormalized) {
        primaryNormalizedMap.delete(existing.primaryNormalized)
      }
      if (existing.secondaryNormalized) {
        secondaryNormalizedMap.delete(existing.secondaryNormalized)
      }
    }
    indexDetail(detail)
  }

  function findMatch(shopifyProduct) {
    const normalizedTitle = normalizeName(shopifyProduct?.title || '')
    if (normalizedTitle) {
      if (primaryNormalizedMap.has(normalizedTitle)) {
        return { pack: primaryNormalizedMap.get(normalizedTitle).pack, reason: 'shopify_name' }
      }
      if (secondaryNormalizedMap.has(normalizedTitle)) {
        return { pack: secondaryNormalizedMap.get(normalizedTitle).pack, reason: 'name' }
      }
    }

    const tokens = tokenizeName(shopifyProduct?.title || '')
    let bestDetail = null
    let bestScore = 0
    for (const detail of candidates.values()) {
      const primaryScore = jaccardSimilarity(tokens, detail.primaryTokens)
      const secondaryScore = detail.secondaryTokens ? jaccardSimilarity(tokens, detail.secondaryTokens) : 0
      const score = Math.max(primaryScore, secondaryScore)
      if (score > bestScore) {
        bestScore = score
        bestDetail = detail
      }
    }
    if (bestDetail && bestScore >= 0.6) {
      return { pack: bestDetail.pack, reason: 'similarity', score: bestScore }
    }
    return null
  }

  return { findMatch, registerOrUpdate }
}

function mapShopifyProducts(products, matcher, packMatcher) {
  const productsById = new Map()
  const productIdMap = new Map()
  const packIdMap = new Map()
  const packUpdates = new Map()
  let reused = 0
  let created = 0
  let packMatched = 0

  for (const product of products) {
    const variant = selectPrimaryVariant(product)
    const shopifyProductId = String(product.id)
    const packMatch = packMatcher ? packMatcher.findMatch(product) : null
    if (packMatch?.pack) {
      packMatched += 1
      const existingPack = packMatch.pack
      const packId = existingPack.id
      const computedShopifyName = typeof product?.title === 'string' ? product.title.trim() : null

      if (computedShopifyName && computedShopifyName.length > 0) {
        const existingName =
          typeof existingPack.shopify_name === 'string' && existingPack.shopify_name.trim().length > 0
            ? existingPack.shopify_name.trim()
            : null
        if (existingName !== computedShopifyName) {
          const current = packUpdates.get(packId)
          const payload = {
            id: packId,
            name: existingPack.name ?? current?.name ?? `Pack ${packId.slice(0, 6)}`,
            shopify_name: computedShopifyName
          }
          packUpdates.set(packId, payload)
          packMatcher.registerOrUpdate({ ...existingPack, shopify_name: computedShopifyName })
        }
      }

      packIdMap.set(shopifyProductId, packId)
      continue
    }

    const match = matcher.findMatch(product)
    const existing = match?.product ?? null
    const supabaseId = existing?.id ?? uuidFrom('shopify-product', product.id)
    if (existing) {
      reused += 1
    } else {
      created += 1
    }

    const name = product?.title?.trim() || existing?.name || `Produit ${product.id}`
    const category = product?.product_type?.trim() || existing?.category || null
    const supplier = existing?.supplier || null
    const price = variant?.price ? toNumber(variant.price) : existing?.price ?? null
    const barcode = variant?.barcode?.trim() || existing?.barcode || null
    const image = product?.image?.src || existing?.image || null
    const existingRow = productsById.get(supabaseId)
    const mergedAlerts =
      (existing?.stock_alerts && typeof existing.stock_alerts === 'object' && Object.keys(existing.stock_alerts).length > 0
        ? existing.stock_alerts
        : existingRow?.stock_alerts && typeof existingRow.stock_alerts === 'object'
        ? existingRow.stock_alerts
        : { ...STOCK_ALERT_TEMPLATE })

    const existingShopifyName = existingRow?.shopify_name || existing?.shopify_name
    const normalizedExistingShopifyName =
      typeof existingShopifyName === 'string' && existingShopifyName.trim().length > 0
        ? existingShopifyName.trim()
        : null
    const computedShopifyName =
      normalizedExistingShopifyName || (typeof product?.title === 'string' ? product.title.trim() : null)

    const row = {
      id: supabaseId,
      name: existing?.name || existingRow?.name || name || `Produit ${shopifyProductId}`,
      shopify_name: computedShopifyName,
      barcode: existingRow?.barcode || barcode || existing?.barcode || null,
      category: existingRow?.category || category || existing?.category || null,
      supplier: existingRow?.supplier || supplier || existing?.supplier || null,
      price: price ?? existingRow?.price ?? existing?.price ?? null,
      image: existingRow?.image || existing?.image || image || null,
      stock_alerts: mergedAlerts
    }

    productsById.set(supabaseId, row)

    matcher.registerOrUpdate(row)
    productIdMap.set(shopifyProductId, supabaseId)
  }

  const rows = Array.from(productsById.values())

  return { rows, productIdMap, packIdMap, packUpdates: Array.from(packUpdates.values()), stats: { reused, created, packMatched } }
}

async function fetchExistingProducts() {
  const { data, error } = await supabase
    .from('products')
    .select('id,name,shopify_name,barcode,category,supplier,price,image,stock_alerts,created_at')
    .order('created_at', { ascending: true })
  if (error) {
    throw new Error(`Failed to load existing products from Supabase: ${error.message}`)
  }
  return data ?? []
}

async function fetchExistingPacks() {
  const { data, error } = await supabase
    .from('packs')
    .select('id,name,shopify_name,items,price,image,created_at')
    .order('created_at', { ascending: true })
  if (error) {
    throw new Error(`Failed to load existing packs from Supabase: ${error.message}`)
  }
  return data ?? []
}

function validateDepot(value) {
  const allowed = ['sabaya', 'charifa', 'consignations', 'shopifyCasa', 'shopifyTetouan']
  if (!allowed.includes(value)) {
    console.warn(`⚠️  Depot "${value}" is not recognised. Falling back to "shopifyCasa".`)
    return 'shopifyCasa'
  }
  return value
}

function parseLinkHeader(header) {
  if (!header) return {}
  return header.split(',').reduce((acc, part) => {
    const match = part.match(/<([^>]+)>;\s*rel="([^"]+)"/)
    if (match) {
      acc[match[2]] = match[1]
    }
    return acc
  }, {})
}

async function fetchPaginated(resource, key, params = {}) {
  const items = []
  let url = new URL(`${resource}.json`, shopBaseUrl)
  for (const [paramKey, paramValue] of Object.entries(params)) {
    if (paramValue === undefined || paramValue === null) continue
    url.searchParams.set(paramKey, String(paramValue))
  }

  while (url) {
    const res = await fetch(url, { headers: shopHeaders })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`Shopify request failed (${res.status} ${res.statusText}) for ${url.pathname}: ${text}`)
    }
    const payload = await res.json()
    const chunk = payload[key] || []
    items.push(...chunk)
    const links = parseLinkHeader(res.headers.get('link'))
    url = links.next ? new URL(links.next) : null
  }

  return items
}

function uuidFrom(namespace, value) {
  const input = `${namespace}:${value}`
  const hash = crypto.createHash('sha1').update(input).digest()
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.subarray(0, 16).toString('hex')
  return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}`
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return 0
  const num = Number.parseFloat(value)
  return Number.isFinite(num) ? num : 0
}

function cleanString(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function pickString(...values) {
  for (const value of values) {
    const cleaned = cleanString(value)
    if (cleaned) return cleaned
  }
  return null
}

function buildFullName(firstParts = [], lastParts = [], fallbackNames = [], fallbackEmails = []) {
  const first = pickString(...firstParts)
  const last = pickString(...lastParts)
  const combined = [first, last].filter(Boolean).join(' ').trim()
  if (combined) return combined
  const fallbackName = pickString(...fallbackNames)
  if (fallbackName) return fallbackName
  return pickString(...fallbackEmails)
}

function resolveOrderCustomerName(order) {
  if (!order) return null
  const shipping = order?.shipping_address || {}
  const billing = order?.billing_address || {}
  return (
    buildFullName(
      [order?.customer?.first_name, shipping?.first_name, billing?.first_name],
      [order?.customer?.last_name, shipping?.last_name, billing?.last_name],
      [shipping?.name, billing?.name],
      [order?.email, order?.contact_email, order?.customer?.email]
    ) || null
  )
}

function mapPaymentMethod(order) {
  const candidates = []
  if (Array.isArray(order?.payment_gateway_names)) {
    candidates.push(...order.payment_gateway_names)
  }
  if (order?.gateway) candidates.push(order.gateway)
  const gateway = (candidates[0] || '').toLowerCase()
  if (gateway.includes('cash')) return 'cash'
  if (gateway.includes('stripe') || gateway.includes('visa') || gateway.includes('mastercard')) return 'card'
  if (gateway.includes('transfer') || gateway.includes('bank')) return 'transfer'
  if (gateway.includes('check')) return 'check'
  return 'card'
}

function extractTrackingNumbers(order) {
  const tracking = new Set()
  for (const fulfillment of order?.fulfillments || []) {
    if (Array.isArray(fulfillment?.tracking_numbers)) {
      fulfillment.tracking_numbers.forEach((num) => {
        if (num) tracking.add(String(num))
      })
    } else if (fulfillment?.tracking_number) {
      tracking.add(String(fulfillment.tracking_number))
    }
  }
  return Array.from(tracking)
}

function extractShippingFee(order) {
  const lines = Array.isArray(order?.shipping_lines) ? order.shipping_lines : []
  if (lines.length > 0) {
    const total = lines.reduce((acc, line) => {
      const amount =
        line?.discounted_price_set?.shop_money?.amount ??
        line?.discounted_price_set?.presentment_money?.amount ??
        line?.price_set?.shop_money?.amount ??
        line?.price_set?.presentment_money?.amount ??
        line?.discounted_price ??
        line?.price
      return acc + toNumber(amount)
    }, 0)
    return Number(total.toFixed(2))
  }
  const fallbackAmount =
    order?.total_shipping_price_set?.shop_money?.amount ??
    order?.total_shipping_price_set?.presentment_money?.amount ??
    order?.total_shipping_price ??
    order?.shipping_price ??
    order?.shipping_lines_subtotal_price_set?.shop_money?.amount ??
    order?.shipping_lines_subtotal_price_set?.presentment_money?.amount
  if (fallbackAmount === undefined || fallbackAmount === null || fallbackAmount === '') return null
  const parsed = toNumber(fallbackAmount)
  return Number(parsed.toFixed(2))
}

function extractShippingZone(order) {
  const lines = Array.isArray(order?.shipping_lines) ? order.shipping_lines : []
  const postalCodes = collectPostalCodeCandidates(order)
  for (const postalCode of postalCodes) {
    const matchedZone = findZoneByPostalCode(postalCode)
    if (matchedZone) return matchedZone
  }

  const zoneHints = []
  const fallbackCandidates = []
  for (const line of lines) {
    fallbackCandidates.push(line?.title, line?.code)
    zoneHints.push(
      line?.shipping_rate_handle,
      line?.title,
      line?.code,
      line?.carrier_identifier,
      line?.delivery_category,
      line?.source
    )
  }
  zoneHints.push(
    order?.shipping_address?.city,
    order?.shipping_address?.province,
    order?.shipping_address?.province_code,
    order?.shipping_address?.country,
    order?.shipping_address?.country_code
  )
  fallbackCandidates.push(order?.shipping_address?.city, order?.shipping_address?.province, order?.shipping_address?.country)

  for (const hint of zoneHints) {
    const matchedZone = findZoneByAlias(hint)
    if (matchedZone) return matchedZone
  }

  return pickString(...fallbackCandidates) || null
}

function extractShippingPostalCode(order) {
  const postalCodes = collectPostalCodeCandidates(order)
  return postalCodes.length > 0 ? postalCodes[0] : null
}

function toSaleRow(order) {
  const createdAt = order?.created_at || new Date().toISOString()
  const updatedAt = order?.updated_at || order?.processed_at || createdAt
  const customerName = resolveOrderCustomerName(order) || order?.shipping_address?.name || null

  return {
    id: uuidFrom('shopify-order', order.id),
    sale_number: order?.name || `SH-${order?.order_number ?? order?.id}`,
    depot_id: defaultDepot,
    contact_id: null,
    subtotal_amount: toNumber(order?.subtotal_price),
    discount_amount: toNumber(order?.total_discounts),
    total_amount: toNumber(order?.total_price),
    payment_method: mapPaymentMethod(order),
    notes: customerName,
    sale_date: createdAt,
    created_by: 'shopify-sync',
    created_at: createdAt,
    updated_at: updatedAt
  }
}

function toSaleLines(order, productIdMap, packIdMap) {
  const saleId = uuidFrom('shopify-order', order.id)
  const lines = []
  for (const item of order?.line_items || []) {
    if (!item) continue
    if (!item.product_id) {
      // Skip items without a product_id (e.g., shipping lines).
      continue
    }
    const shopifyProductId = String(item.product_id)
    const resolvedPackId = packIdMap.get(shopifyProductId) || null
    const resolvedProductId =
      resolvedPackId === null
        ? productIdMap.get(shopifyProductId) || uuidFrom('shopify-product', item.product_id)
        : null
    const unitPrice = toNumber(item.price)
    const quantity = toNumber(item.quantity)
    lines.push({
      id: uuidFrom('shopify-order-line', `${order.id}:${item.id}`),
      sale_id: saleId,
      product_id: resolvedProductId,
      pack_id: resolvedPackId,
      product_name: item.name || item.title || (resolvedPackId ? 'Pack Shopify' : 'Produit Shopify'),
      quantity,
      unit_price: unitPrice,
      total_price: Number((unitPrice * quantity).toFixed(2)),
      created_at: order?.created_at || new Date().toISOString()
    })
  }
  return lines
}

function toShipmentRow(order) {
  return {
    sale_id: uuidFrom('shopify-order', order.id),
    shopify_order_id: String(order.id),
    shipping_address: order?.shipping_address || null,
    shipping_lines: order?.shipping_lines || [],
    shipping_fee: extractShippingFee(order),
    shipping_zone: extractShippingZone(order),
    shipping_postal_code: extractShippingPostalCode(order),
    fulfillments: order?.fulfillments || [],
    delivery_status: order?.fulfillment_status || null,
    tracking_numbers: extractTrackingNumbers(order),
    raw_order: order,
    synced_at: new Date().toISOString()
  }
}

async function upsertChunked(table, rows, options = {}) {
  if (!rows || rows.length === 0) return
  for (let idx = 0; idx < rows.length; idx += SUPABASE_CHUNK_SIZE) {
    const chunk = rows.slice(idx, idx + SUPABASE_CHUNK_SIZE)
    const { error } = await supabase.from(table).upsert(chunk, options)
    if (error) {
      throw new Error(`Failed to upsert into ${table}: ${error.message}`)
    }
  }
}

async function syncShopify() {
  console.log(`🛒 Syncing Shopify data from ${shopDomain} (API ${shopApiVersion})`)

  const existingProducts = await fetchExistingProducts()
  const existingPacks = await fetchExistingPacks()
  const matcher = createProductMatcher(existingProducts)
  const packMatcher = createPackMatcher(existingPacks)
  console.log(
    `  Loaded ${existingProducts.length} existing products and ${existingPacks.length} packs for matching`
  )

  console.log('→ Fetching products...')
  const products = await fetchPaginated('products', 'products', { limit: 250 })
  console.log(`  Retrieved ${products.length} products`)

  console.log('→ Fetching orders...')
  const ordersRaw = await fetchPaginated('orders', 'orders', {
    limit: 250,
    status: 'any',
    order: 'created_at asc',
    ...(orderStartIso ? { created_at_min: orderStartIso } : {})
  })
  const orders = orderStartIso
    ? ordersRaw.filter((order) => {
        const createdAt = order?.created_at || order?.processed_at || order?.updated_at
        if (!createdAt) return false
        const ts = new Date(createdAt).valueOf()
        if (Number.isNaN(ts)) return false
        return ts >= orderStartEpoch
      })
    : ordersRaw
  const orderWindowNote = orderStartIso ? ` from ${SHOPIFY_ORDER_START}` : ''
  console.log(`  Retrieved ${ordersRaw.length} orders (kept ${orders.length}${orderWindowNote})`)

  const {
    rows: productRows,
    productIdMap,
    packIdMap,
    packUpdates,
    stats: productStats
  } = mapShopifyProducts(products, matcher, packMatcher)
  const saleRows = orders.map(toSaleRow)
  const saleLineRows = orders.flatMap((order) => toSaleLines(order, productIdMap, packIdMap))
  const shipmentRows = orders.map(toShipmentRow)

  console.log('→ Upserting products into Supabase...')
  await upsertChunked('products', productRows, { onConflict: 'id' })
  console.log(
    `  Upserted ${productRows.length} products (${productStats.reused} matched, ${productStats.created} new, ${productStats.packMatched} matched packs)`
  )

  if (packUpdates.length > 0) {
    const packPayload = packUpdates.map((pack) => ({
      id: pack.id,
      name: pack.name ?? `Pack ${pack.id.slice(0, 6)}`,
      shopify_name: pack.shopify_name ?? null
    }))
    console.log('→ Updating packs with Shopify metadata...')
    await upsertChunked('packs', packPayload, { onConflict: 'id' })
    console.log(`  Updated ${packUpdates.length} packs`)
  }

  console.log('→ Upserting sales (orders)...')
  await upsertChunked('sales', saleRows, { onConflict: 'id' })
  console.log(`  Upserted ${saleRows.length} sales`)

  console.log('→ Upserting sale lines (order items)...')
  await upsertChunked('sale_lines', saleLineRows, { onConflict: 'id' })
  console.log(`  Upserted ${saleLineRows.length} sale lines`)

  console.log('→ Upserting shipping details...')
  await upsertChunked('shopify_shipments', shipmentRows, { onConflict: 'sale_id' })
  console.log(`  Upserted ${shipmentRows.length} shipment rows`)

  console.log('✅ Shopify sync complete')
}

syncShopify().catch((err) => {
  console.error('❌ Sync failed:', err)
  process.exit(1)
})
