export type ShopifyDepot = 'shopifyCasa' | 'shopifyTetouan'

export const SHOPIFY_DEPOT_CASA: ShopifyDepot
export const SHOPIFY_DEPOT_TETOUAN: ShopifyDepot
export const SHOPIFY_DEPOTS: ShopifyDepot[]
export const SHOPIFY_TETOUAN_CUTOFF_ISO: string
export const SHOPIFY_TETOUAN_CUTOFF_MS: number
export const SHOPIFY_CASA_HISTORY_START_ISO: string
export const SHOPIFY_TETOUAN_HISTORY_START_ISO: string

export function sanitizeDepotId(value?: string | null, fallback?: ShopifyDepot): ShopifyDepot
export function hasFractionalShippingFee(value: unknown): boolean
export function resolveShopifyDepot(options?: {
  shippingFee?: unknown
  createdAt?: string | null
  fallbackDepot?: ShopifyDepot
}): ShopifyDepot

export function normalizeShopifyLabel(value: unknown): string | null
export function generateLabelCandidates(value: unknown): string[]
export function generatePackSpecificCandidates(value: unknown): string[]
export function isLikelyPackLabel(value: unknown): boolean
export function isLikelyPack(line: unknown): boolean
