import { resolveShopifyDepot } from "../shared/core.ts"
import type { DepotId } from "../types.ts"
import { extractShippingFee, extractShippingZone, extractTrackingNumbers } from "./shipping.ts"
import { cleanString, sanitizeDate, toNumber } from "./utils.ts"
import { uuidFrom } from "./uuid.ts"
import { STOCK_ALERT_TEMPLATE } from "./constants.ts"

export function mapOrderToSale(order: any, saleId: string, depotId: DepotId) {
  const createdAt = sanitizeDate(order?.created_at) ?? new Date().toISOString()
  const updatedAt = sanitizeDate(order?.updated_at) ?? sanitizeDate(order?.processed_at) ?? createdAt
  const customerName = resolveOrderCustomerName(order) ?? order?.shipping_address?.name ?? null

  return {
    id: saleId,
    sale_number: order?.name ?? (order?.order_number ? `SH-${order.order_number}` : null),
    depot_id: depotId,
    contact_id: null,
    subtotal_amount: toNumber(order?.subtotal_price),
    discount_amount: toNumber(order?.total_discounts),
    total_amount: toNumber(order?.total_price),
    payment_method: mapPaymentMethod(order),
    notes: customerName,
    sale_date: createdAt,
    created_by: "shopify-sync",
    created_at: createdAt,
    updated_at: updatedAt,
  }
}

export function resolveDepotForOrder(order: any, fallbackDepot: DepotId): DepotId {
  const createdAt =
    sanitizeDate(order?.created_at) ?? sanitizeDate(order?.processed_at) ?? sanitizeDate(order?.updated_at) ?? null
  const shippingFee = extractShippingFee(order)
  return resolveShopifyDepot({
    shippingFee,
    createdAt,
    fallbackDepot,
  }) as DepotId
}

export async function mapLineToLineItem(order: any, line: any, target: { type: "product" | "pack"; id: string }) {
  const lineId = await uuidFrom("shopify-order-line", `${order.id}:${line.id}`)
  const unitPrice = toNumber(line?.price)
  const quantity = toNumber(line?.quantity ?? 0)
  return {
    id: lineId,
    product_id: target.type === "product" ? target.id : null,
    pack_id: target.type === "pack" ? target.id : null,
    product_name: line?.name ?? line?.title ?? "Produit Shopify",
    quantity,
    unit_price: unitPrice,
    total_price: Number((unitPrice * quantity).toFixed(2)),
    created_at: sanitizeDate(order?.created_at) ?? new Date().toISOString(),
  }
}

export async function mapOrderToShipment(order: any, saleId: string) {
  return {
    sale_id: saleId,
    shopify_order_id: String(order.id),
    shipping_address: order?.shipping_address ?? null,
    shipping_lines: order?.shipping_lines ?? [],
    shipping_fee: extractShippingFee(order),
    shipping_zone: extractShippingZone(order),
    shipping_postal_code: order?.shipping_address?.zip ?? null,
    fulfillments: order?.fulfillments ?? [],
    delivery_status: order?.fulfillment_status ?? null,
    tracking_numbers: extractTrackingNumbers(order),
    raw_order: order,
    synced_at: new Date().toISOString(),
  }
}

export function resolveOrderCustomerName(order: any) {
  const shipping = order?.shipping_address ?? {}
  const billing = order?.billing_address ?? {}
  const customer = order?.customer ?? {}

  const parts = [
    customer?.first_name,
    shipping?.first_name,
    billing?.first_name,
    customer?.last_name,
    shipping?.last_name,
    billing?.last_name,
  ]

  const full = parts.map(cleanString).filter(Boolean)
  if (full.length >= 2) {
    return `${full[0]} ${full[full.length - 1]}`.trim()
  }

  return (
    cleanString(shipping?.name) ??
    cleanString(billing?.name) ??
    cleanString(order?.email) ??
    cleanString(order?.contact_email) ??
    null
  )
}

export function mapPaymentMethod(order: any) {
  const candidates: string[] = []
  if (Array.isArray(order?.payment_gateway_names)) candidates.push(...order.payment_gateway_names)
  if (order?.gateway) candidates.push(order.gateway)
  const gateway = (candidates[0] ?? "").toLowerCase()
  if (gateway.includes("cash")) return "cash"
  if (gateway.includes("stripe") || gateway.includes("visa") || gateway.includes("mastercard")) return "card"
  if (gateway.includes("transfer") || gateway.includes("bank")) return "transfer"
  if (gateway.includes("check")) return "check"
  return gateway ? gateway : "card"
}

export function mapLineToPack(line: any, packId: string, inferredName: string | null) {
  const baseName = inferredName ?? cleanString(line?.title) ?? cleanString(line?.name) ?? `Pack Shopify ${line?.product_id ?? ""}`
  const price = toNumber(line?.price)
  const items = Array.isArray(line?.properties) ? line.properties : []
  return {
    id: packId,
    name: baseName,
    shopify_name: cleanString(line?.title) ?? cleanString(line?.name) ?? baseName,
    price,
    image: null,
    items: items,
  }
}

export function mapLineToProduct(line: any, productId: string) {
  const price = toNumber(line?.price)
  const cleanedName = cleanString(line?.title) ?? cleanString(line?.name) ?? `Produit Shopify ${line?.product_id ?? ""}`
  const shopifyName = cleanString(line?.title) ?? null

  return {
    id: productId,
    name: cleanedName,
    shopify_name: shopifyName,
    barcode: cleanString(line?.barcode) ?? cleanString(line?.sku) ?? null,
    category: cleanString(line?.product_type) ?? null,
    supplier: cleanString(line?.vendor) ?? null,
    price,
    image: null,
    stock_alerts: STOCK_ALERT_TEMPLATE,
  }
}
