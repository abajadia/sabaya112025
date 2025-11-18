export const SHOPIFY_DEPOT_CASA = 'shopifyCasa'
export const SHOPIFY_DEPOT_TETOUAN = 'shopifyTetouan'
export const SHOPIFY_DEPOTS = [SHOPIFY_DEPOT_CASA, SHOPIFY_DEPOT_TETOUAN]
export const SHOPIFY_TETOUAN_CUTOFF_ISO = '2025-11-10T12:00:00.000Z'
export const SHOPIFY_TETOUAN_CUTOFF_MS = Date.parse(SHOPIFY_TETOUAN_CUTOFF_ISO)
export const SHOPIFY_CASA_HISTORY_START_ISO = '2025-11-03T16:00:00.000Z'
export const SHOPIFY_TETOUAN_HISTORY_START_ISO = '2025-11-10T12:00:00.000Z'

export function sanitizeDepotId(value?: string | null, fallback: string = SHOPIFY_DEPOT_CASA) {
  const normalized = typeof value === 'string' && value.trim().length > 0 ? value.trim() : ''
  if (SHOPIFY_DEPOTS.includes(normalized as typeof SHOPIFY_DEPOT_CASA | typeof SHOPIFY_DEPOT_TETOUAN)) return normalized
  return fallback
}

export function hasFractionalShippingFee(value: unknown) {
  if (value === null || value === undefined) return false
  const num = Number(value)
  if (!Number.isFinite(num)) return false
  const cents = Math.round(num * 100)
  return cents % 100 !== 0
}

export function resolveShopifyDepot({
  shippingFee = null,
  createdAt = null,
  fallbackDepot = SHOPIFY_DEPOT_CASA,
}: {
  shippingFee?: unknown
  createdAt?: string | null
  fallbackDepot?: string
} = {}) {
  const createdTs = createdAt ? Date.parse(createdAt) : NaN
  if (!Number.isFinite(createdTs) || createdTs < SHOPIFY_TETOUAN_CUTOFF_MS) {
    return SHOPIFY_DEPOT_CASA
  }

  if (shippingFee === null || shippingFee === undefined || shippingFee === '') {
    return SHOPIFY_DEPOT_CASA
  }

  return hasFractionalShippingFee(shippingFee) ? SHOPIFY_DEPOT_TETOUAN : SHOPIFY_DEPOT_CASA
}

export function normalizeShopifyLabel(value: unknown) {
  if (value === null || value === undefined) return null
  const str = typeof value === 'string' ? value : String(value)
  const trimmed = str.trim()
  if (!trimmed) return null
  const withoutDiacritics = trimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const sanitized = withoutDiacritics.replace(/[^a-zA-Z0-9\s]/g, ' ')
  const collapsed = sanitized.replace(/\s+/g, ' ').trim().toLowerCase()
  return collapsed.length ? collapsed : null
}

export function generateLabelCandidates(value: unknown) {
  const base = normalizeShopifyLabel(value)
  if (!base) return []
  const candidates = new Set([base])
  const tight = base.replace(/\s+/g, '')
  if (tight.length) candidates.add(tight)
  return Array.from(candidates)
}

export function generatePackSpecificCandidates(value: unknown) {
  const base = normalizeShopifyLabel(value)
  if (!base) return []
  const tokens = base.split(' ').filter(Boolean)
  const variants = new Set<string>()
  if (tokens.length) {
    variants.add(tokens.join(' '))
    const withoutPack = tokens.filter((token) => token !== 'pack')
    if (withoutPack.length) variants.add(withoutPack.join(' '))
    const withoutPackLike = tokens.filter((token) => !['pack', 'coffret', 'set', 'lot'].includes(token))
    if (withoutPackLike.length) variants.add(withoutPackLike.join(' '))
  }
  return Array.from(variants)
}

export function isLikelyPackLabel(value: unknown) {
  if (!value) return false
  const normalized = normalizeShopifyLabel(value)
  if (!normalized) return false
  return /pack|coffret|set|lot/.test(normalized)
}

export function isLikelyPack(line: any) {
  if (!line) return false
  return (
    isLikelyPackLabel(line?.title) ||
    isLikelyPackLabel(line?.name) ||
    isLikelyPackLabel(line?.sku) ||
    isLikelyPackLabel(line?.product_type) ||
    isLikelyPackLabel(line?.vendor)
  )
}
