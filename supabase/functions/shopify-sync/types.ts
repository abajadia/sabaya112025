export type DepotId = "sabaya" | "charifa" | "consignations" | "shopifyCasa" | "shopifyTetouan"

export type SyncPayload = {
  depotId?: DepotId
  since?: string
  limit?: number
}

export type SyncStats = {
  productsPrepared: number
  packsPrepared: number
  salesPrepared: number
  lineItemsPrepared: number
  shipmentsPrepared: number
  productMatches: number
  packMatches: number
  unmatchedLines: number
  ambiguousLines: number
  since?: string | null
  lastOrderCreatedAt?: string | null
}

export type CatalogEntry = {
  id: string
  type: "product" | "pack"
  shopifyName: string | null
  name: string | null
  image: string | null
  createdAt: string | null
}

export type CatalogIndex = {
  byName: Map<string, CatalogEntry[]>
}

export type CatalogMatchResolution =
  | { kind: "pack"; entry: CatalogEntry; normalizedLabel: string; ambiguous: boolean }
  | { kind: "product"; entry: CatalogEntry; normalizedLabel: string; ambiguous: boolean }
  | { kind: "none"; normalizedLabel: string | null }

export type LineResolution =
  | { kind: "pack"; packId: string; ambiguous: boolean; normalizedTitle: string | null }
  | { kind: "product"; productId: string; ambiguous: boolean; normalizedTitle: string | null }
  | {
      kind: "new-pack"
      packId: string
      prepared: boolean
      normalizedTitle: string | null
      inferredName: string | null
    }
  | {
      kind: "new-product"
      productId: string
      prepared: boolean
      reason: "no-match"
      normalizedTitle: string | null
    }

export type SaleLineTarget =
  | { type: "product"; id: string }
  | { type: "pack"; id: string }

export type UnmatchedLineReport = {
  orderId: string
  orderName: string | null
  lineId: string
  shopifyProductId: string
  shopifyTitle: string | null
  shopifySku: string | null
  normalizedTitle: string | null
  reason: "no-match" | "ambiguous"
  matchedId?: string | null
  matchedType?: "product" | "pack"
}
