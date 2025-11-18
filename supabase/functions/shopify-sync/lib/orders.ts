import { isLikelyPack } from "../shared/core.ts"
import type { CatalogIndex, DepotId, LineResolution, UnmatchedLineReport } from "../types.ts"
import { resolveLineAgainstCatalog } from "./catalog.ts"
import { extractShippingFee } from "./shipping.ts"
import { cleanString } from "./utils.ts"
import { uuidFrom } from "./uuid.ts"
import {
  mapLineToLineItem,
  mapOrderToSale,
  mapOrderToShipment,
  mapLineToPack,
  mapLineToProduct,
  resolveDepotForOrder,
} from "./mappers.ts"

export async function prepareSyncPayload(orders: any[], fallbackDepot: DepotId, catalog: CatalogIndex) {
  const productRows: any[] = []
  const packRows: any[] = []
  const saleRows: any[] = []
  const shipmentRows: any[] = []

  const resolutionCache = new Map<string, LineResolution>()

  const sortedOrders = orders
    .slice()
    .sort((a, b) => new Date(a?.created_at ?? 0).valueOf() - new Date(b?.created_at ?? 0).valueOf())

  let productMatches = 0
  let packMatches = 0
  let packsPrepared = 0
  let unmatchedLines = 0
  let ambiguousLines = 0
  let lineItemsPrepared = 0
  const unmatchedLineDetails: UnmatchedLineReport[] = []

  for (const order of sortedOrders) {
    if (!order?.id) continue

    const saleId = await uuidFrom("shopify-order", order.id)
    const targetDepot = resolveDepotForOrder(order, fallbackDepot)
    const lineItems: any[] = []

    for (const line of order?.line_items ?? []) {
      if (!line?.id || !line?.product_id) continue
      const shopifyProductId = String(line.product_id)
      let resolution = resolutionCache.get(shopifyProductId)

      if (!resolution) {
        const match = resolveLineAgainstCatalog(line, catalog)
        if (match.kind === "pack") {
          resolution = {
            kind: "pack",
            packId: match.entry.id,
            ambiguous: match.ambiguous,
            normalizedTitle: match.normalizedLabel,
          }
        } else if (match.kind === "product") {
          resolution = {
            kind: "product",
            productId: match.entry.id,
            ambiguous: match.ambiguous,
            normalizedTitle: match.normalizedLabel,
          }
        } else if (isLikelyPack(line)) {
          const generatedId = await uuidFrom("shopify-pack", shopifyProductId)
          resolution = {
            kind: "new-pack",
            packId: generatedId,
            prepared: false,
            normalizedTitle: match.normalizedLabel,
            inferredName: cleanString(line?.title) ?? cleanString(line?.name) ?? null,
          }
        } else {
          const generatedId = await uuidFrom("shopify-product", shopifyProductId)
          resolution = {
            kind: "new-product",
            productId: generatedId,
            prepared: false,
            reason: "no-match",
            normalizedTitle: match.normalizedLabel,
          }
        }
        resolutionCache.set(shopifyProductId, resolution)
      }

      if (resolution.kind === "pack") {
        packMatches += 1
        if (resolution.ambiguous) {
          ambiguousLines += 1
          unmatchedLineDetails.push(
            buildUnmatchedLineReport(order, line, shopifyProductId, resolution.normalizedTitle, "ambiguous", {
              id: resolution.packId,
              type: "pack",
            }),
          )
        }
        lineItems.push(await mapLineToLineItem(order, line, { type: "pack", id: resolution.packId }))
        lineItemsPrepared += 1
        continue
      }

      if (resolution.kind === "new-pack") {
        if (!resolution.prepared) {
          packRows.push(mapLineToPack(line, resolution.packId, resolution.inferredName))
          resolution.prepared = true
          packsPrepared += 1
        }
        lineItems.push(await mapLineToLineItem(order, line, { type: "pack", id: resolution.packId }))
        lineItemsPrepared += 1
        continue
      }

      if (resolution.kind === "product") {
        productMatches += 1
        if (resolution.ambiguous) {
          ambiguousLines += 1
          unmatchedLineDetails.push(
            buildUnmatchedLineReport(order, line, shopifyProductId, resolution.normalizedTitle, "ambiguous", {
              id: resolution.productId,
              type: "product",
            }),
          )
        }
        lineItems.push(await mapLineToLineItem(order, line, { type: "product", id: resolution.productId }))
        lineItemsPrepared += 1
        continue
      }

      if (!resolution.prepared) {
        productRows.push(mapLineToProduct(line, resolution.productId))
        resolution.prepared = true
      }

      lineItems.push(await mapLineToLineItem(order, line, { type: "product", id: resolution.productId }))
      lineItemsPrepared += 1

      unmatchedLines += 1
      unmatchedLineDetails.push(
        buildUnmatchedLineReport(order, line, shopifyProductId, resolution.normalizedTitle, "no-match"),
      )
    }

    saleRows.push({
      ...mapOrderToSale(order, saleId, targetDepot),
      line_items: lineItems,
    })
    shipmentRows.push(await mapOrderToShipment(order, saleId))
  }

  const lastOrderCreatedAt = saleRows.length ? saleRows[saleRows.length - 1]?.sale_date ?? null : null

  return {
    productRows,
    saleRows,
    packRows,
    shipmentRows,
    lastOrderCreatedAt,
    lineItemsPrepared,
    matchStats: {
      productMatches,
      packMatches,
      unmatchedLines,
      ambiguousLines,
    },
    unmatchedLineDetails,
    packsPrepared,
  }
}

function buildUnmatchedLineReport(
  order: any,
  line: any,
  shopifyProductId: string,
  normalizedTitle: string | null,
  reason: "no-match" | "ambiguous",
  matched?: { id: string; type: "product" | "pack" } | null,
): UnmatchedLineReport {
  return {
    orderId: order?.id ? String(order.id) : "",
    orderName: cleanString(order?.name) ?? null,
    lineId: line?.id ? String(line.id) : "",
    shopifyProductId,
    shopifyTitle: cleanString(line?.title) ?? cleanString(line?.name) ?? null,
    shopifySku: cleanString(line?.sku) ?? null,
    normalizedTitle,
    reason,
    matchedId: matched?.id ?? null,
    matchedType: matched?.type,
  }
}

export { isLikelyPack } from "../shared/core.ts"
