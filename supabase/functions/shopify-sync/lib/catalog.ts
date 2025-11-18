import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"
import {
  generateLabelCandidates,
  generatePackSpecificCandidates,
  isLikelyPack,
  normalizeShopifyLabel,
} from "../shared/core.ts"
import type { CatalogEntry, CatalogIndex, CatalogMatchResolution } from "../types.ts"

export async function loadCatalogIndex(client: ReturnType<typeof createClient>): Promise<CatalogIndex> {
  const index: CatalogIndex = { byName: new Map() }
  const productMap = new Map<string, CatalogEntry>()

  const [{ data: products, error: productsError }, { data: packs, error: packsError }] = await Promise.all([
    client.from("products").select("id,shopify_name,name,image,created_at"),
    client.from("packs").select("id,shopify_name,name,image,created_at"),
  ])

  if (productsError) throw productsError
  if (packsError) throw packsError

  for (const row of products ?? []) {
    if (!row) continue
    const entry: CatalogEntry = {
      id: String(row.id),
      type: "product",
      shopifyName: row.shopify_name ?? null,
      name: row.name ?? null,
      image: row.image ?? null,
      createdAt: row.created_at ?? null,
    }
    productMap.set(entry.id, entry)
    for (const key of collectNormalizedCatalogKeys(entry)) {
      addCatalogEntry(index, key, entry)
    }
  }

  for (const row of packs ?? []) {
    if (!row) continue
    const entry: CatalogEntry = {
      id: String(row.id),
      type: "pack",
      shopifyName: row.shopify_name ?? null,
      name: row.name ?? null,
      image: row.image ?? null,
      createdAt: row.created_at ?? null,
    }
    for (const key of collectNormalizedCatalogKeys(entry)) {
      addCatalogEntry(index, key, entry)
    }
  }

  const { data: aliasRows, error: aliasError } = await client
    .from("product_shopify_aliases")
    .select("product_id, alias")

  if (aliasError && aliasError.code !== "PGRST116" && aliasError.code !== "42P01") {
    throw aliasError
  }

  for (const row of aliasRows ?? []) {
    const productId = row?.product_id ? String(row.product_id) : null
    const alias = typeof row?.alias === "string" ? row.alias.trim() : ""
    if (!productId || !alias) continue
    const entry = productMap.get(productId)
    if (!entry) continue
    for (const key of generateLabelCandidates(alias)) {
      addCatalogEntry(index, key, entry)
    }
  }

  return index
}

export function resolveLineAgainstCatalog(line: any, catalog: CatalogIndex): CatalogMatchResolution {
  const labels: string[] = []
  const pushLabel = (value: unknown) => {
    for (const normalized of generateLabelCandidates(value)) {
      if (!labels.includes(normalized)) labels.push(normalized)
    }
    if (isLikelyPackLabel(value)) {
      for (const variant of generatePackSpecificCandidates(value)) {
        if (!labels.includes(variant)) labels.push(variant)
      }
    }
  }

  pushLabel(line?.title)
  pushLabel(line?.name)
  pushLabel(line?.sku)

  for (const label of labels) {
    const candidates = catalog.byName.get(label)
    if (!candidates || candidates.length === 0) continue
    const packEntries = candidates.filter((entry) => entry.type === "pack")
    if (packEntries.length > 0) {
      const selected = pickBestCandidate(packEntries)
      return {
        kind: "pack",
        entry: selected,
        normalizedLabel: label,
        ambiguous: packEntries.length > 1,
      }
    }

    const productEntries = candidates.filter((entry) => entry.type === "product")
    if (productEntries.length > 0) {
      const selected = pickBestCandidate(productEntries)
      return {
        kind: "product",
        entry: selected,
        normalizedLabel: label,
        ambiguous: productEntries.length > 1,
      }
    }
  }

  return { kind: "none", normalizedLabel: labels[0] ?? null }
}

function collectNormalizedCatalogKeys(entry: CatalogEntry) {
  const keys = new Set<string>()
  for (const key of generateLabelCandidates(entry.shopifyName)) keys.add(key)
  for (const key of generateLabelCandidates(entry.name)) keys.add(key)
  if (entry.type === "pack") {
    for (const key of generatePackSpecificCandidates(entry.shopifyName)) keys.add(key)
    for (const key of generatePackSpecificCandidates(entry.name)) keys.add(key)
  }
  return Array.from(keys)
}

function addCatalogEntry(index: CatalogIndex, key: string, entry: CatalogEntry) {
  if (!key) return
  const existing = index.byName.get(key)
  if (!existing) {
    index.byName.set(key, [entry])
    return
  }
  const alreadyPresent = existing.some((candidate) => candidate.id === entry.id && candidate.type === entry.type)
  if (!alreadyPresent) existing.push(entry)
}

function isLikelyPackLabel(value: unknown) {
  if (!value) return false
  const normalized = normalizeShopifyLabel(value)
  if (!normalized) return false
  return /pack|coffret|set|lot/.test(normalized)
}

function pickBestCandidate(candidates: CatalogEntry[]): CatalogEntry {
  if (candidates.length <= 1) {
    return candidates[0]
  }

  const withImage = candidates.filter((entry) => (entry.image ?? "").toString().trim().length > 0)
  if (withImage.length === 1) {
    return withImage[0]
  }
  if (withImage.length > 1) {
    candidates = withImage
  }

  return candidates.reduce<CatalogEntry>((best, candidate) => {
    if (!best) return candidate
    const bestTimeRaw = best.createdAt ? Date.parse(best.createdAt) : Number.POSITIVE_INFINITY
    const candidateTimeRaw = candidate.createdAt ? Date.parse(candidate.createdAt) : Number.POSITIVE_INFINITY
    const bestTime = Number.isFinite(bestTimeRaw) ? bestTimeRaw : Number.POSITIVE_INFINITY
    const candidateTime = Number.isFinite(candidateTimeRaw) ? candidateTimeRaw : Number.POSITIVE_INFINITY
    if (candidateTime < bestTime) return candidate
    return best
  }, candidates[0])
}
