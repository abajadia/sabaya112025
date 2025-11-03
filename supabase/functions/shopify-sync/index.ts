import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const SHOP_DOMAIN = (Deno.env.get("SHOPIFY_SHOP_DOMAIN") ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "")
const SHOP_ACCESS_TOKEN = Deno.env.get("SHOPIFY_ACCESS_TOKEN") ?? ""
const SHOP_API_VERSION = Deno.env.get("SHOPIFY_API_VERSION") ?? "2025-10"
const DEFAULT_DEPOT = validateDepot(Deno.env.get("SHOPIFY_DEFAULT_DEPOT") ?? "shopifyCasa")

const SUPABASE_URL =
  Deno.env.get("SUPABASE_URL") ??
  Deno.env.get("LOCAL_SUPABASE_URL") ??
  Deno.env.get("VITE_SUPABASE_URL") ??
  Deno.env.get("SB_URL") ??
  ""

const SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("LOCAL_SUPABASE_SERVICE_ROLE_KEY") ??
  Deno.env.get("SB_SERVICE_ROLE_KEY") ??
  ""

if (!SHOP_DOMAIN || !SHOP_ACCESS_TOKEN) {
  console.error("Shopify environment variables are missing")
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error("Supabase service credentials are missing")
}

const supabase = SUPABASE_URL && SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY) : null

const SHOP_BASE_URL = `https://${SHOP_DOMAIN}/admin/api/${SHOP_API_VERSION}/`

const SHOP_HEADERS = {
  "X-Shopify-Access-Token": SHOP_ACCESS_TOKEN,
  Accept: "application/json",
  "Content-Type": "application/json",
}

const STOCK_ALERT_TEMPLATE = {
  sabaya: 0,
  charifa: 0,
  consignations: 0,
  shopifyCasa: 0,
  shopifyTetouan: 0,
}

type DepotId = "sabaya" | "charifa" | "consignations" | "shopifyCasa" | "shopifyTetouan"

type SyncPayload = {
  depotId?: DepotId
  since?: string
  limit?: number
}

type SyncStats = {
  productsPrepared: number
  salesPrepared: number
  saleLinesPrepared: number
  shipmentsPrepared: number
  since?: string | null
  lastOrderCreatedAt?: string | null
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  if (!supabase || !SHOP_DOMAIN || !SHOP_ACCESS_TOKEN) {
    return new Response(
      JSON.stringify({
        error:
          "Shopify synchronisation is not configured. Missing SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY or SHOPIFY credentials.",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    )
  }

  let payload: SyncPayload
  try {
    payload = await req.json()
  } catch (err) {
    console.error("Invalid JSON payload", err)
    return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }

  const depotId = validateDepot(payload.depotId ?? DEFAULT_DEPOT)
  const limit = clampNumber(payload.limit ?? 250, 1, 250)

  try {
    const since =
      sanitizeDate(payload.since) ??
      (await fetchLastShopifySyncDate(supabase, depotId)) ??
      null

    const orders = await fetchShopifyOrders({
      createdAtMin: since ? subtractMinutes(since, 2) : undefined,
      limit,
    })

    if (orders.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          stats: {
            productsPrepared: 0,
            salesPrepared: 0,
            saleLinesPrepared: 0,
            shipmentsPrepared: 0,
            since,
            lastOrderCreatedAt: null,
          },
          message: "Aucune nouvelle commande Shopify.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      )
    }

    const syncResult = await prepareSyncPayload(orders, depotId)

    await upsertChunked(supabase, "products", syncResult.productRows, {
      onConflict: "id",
      ignoreDuplicates: true,
    })
    await upsertChunked(supabase, "sales", syncResult.saleRows, {
      onConflict: "id",
    })
    await upsertChunked(supabase, "sale_lines", syncResult.saleLineRows, {
      onConflict: "id",
    })
    await upsertChunked(supabase, "shopify_shipments", syncResult.shipmentRows, {
      onConflict: "sale_id",
    })

    const stats: SyncStats = {
      productsPrepared: syncResult.productRows.length,
      salesPrepared: syncResult.saleRows.length,
      saleLinesPrepared: syncResult.saleLineRows.length,
      shipmentsPrepared: syncResult.shipmentRows.length,
      since,
      lastOrderCreatedAt: syncResult.lastOrderCreatedAt ?? null,
    }

    return new Response(
      JSON.stringify({
        success: true,
        stats,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    )
  } catch (error) {
    console.error("Shopify sync failed", error)
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }
})

function validateDepot(value: string): DepotId {
  const allowed: DepotId[] = ["sabaya", "charifa", "consignations", "shopifyCasa", "shopifyTetouan"]
  if (!allowed.includes(value as DepotId)) {
    console.warn(`Depot "${value}" non reconnu. Utilisation de "shopifyCasa".`)
    return "shopifyCasa"
  }
  return value as DepotId
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, Math.floor(value)))
}

function sanitizeDate(value?: string | null) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.valueOf())) return null
  return parsed.toISOString()
}

function subtractMinutes(value: string, minutes: number) {
  const parsed = new Date(value)
  const shifted = new Date(parsed.getTime() - minutes * 60_000)
  return shifted.toISOString()
}

async function fetchLastShopifySyncDate(client: ReturnType<typeof createClient>, depotId: DepotId) {
  const { data, error } = await client
    .from("sales")
    .select("sale_date")
    .eq("depot_id", depotId)
    .eq("created_by", "shopify-sync")
    .order("sale_date", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error && error.code !== "PGRST116") {
    throw error
  }

  return data?.sale_date ?? null
}

function parseLinkHeader(header: string | null) {
  if (!header) return {}
  return header.split(",").reduce<Record<string, string>>((acc, part) => {
    const match = part.match(/<([^>]+)>;\s*rel="([^"]+)"/)
    if (match) {
      acc[match[2]] = match[1]
    }
    return acc
  }, {})
}

async function fetchShopifyOrders(options: { createdAtMin?: string; limit: number }) {
  const orders: any[] = []
  let url = new URL("orders.json", SHOP_BASE_URL)
  url.searchParams.set("status", "any")
  url.searchParams.set("order", "created_at asc")
  url.searchParams.set("limit", String(options.limit))
  url.searchParams.set(
    "fields",
    [
      "id",
      "name",
      "order_number",
      "created_at",
      "updated_at",
      "processed_at",
      "subtotal_price",
      "total_discounts",
      "total_price",
      "payment_gateway_names",
      "gateway",
      "email",
      "contact_email",
      "customer",
      "billing_address",
      "shipping_address",
      "shipping_lines",
      "fulfillment_status",
      "fulfillments",
      "line_items",
    ].join(","),
  )

  if (options.createdAtMin) {
    url.searchParams.set("created_at_min", options.createdAtMin)
  }

  while (url) {
    const res = await fetch(url.toString(), { headers: SHOP_HEADERS })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`Shopify request failed (${res.status} ${res.statusText}): ${text}`)
    }
    const payload = await res.json()
    const chunk = Array.isArray(payload?.orders) ? payload.orders : []
    orders.push(...chunk)
    const links = parseLinkHeader(res.headers.get("link"))
    url = links.next ? new URL(links.next) : null
    if (orders.length >= options.limit) break
  }

  return orders.slice(0, options.limit)
}

async function prepareSyncPayload(orders: any[], depotId: DepotId) {
  const productRows: any[] = []
  const saleRows: any[] = []
  const saleLineRows: any[] = []
  const shipmentRows: any[] = []

  const productCache = new Map<string, { id: string; prepared: boolean }>()

  const sortedOrders = orders.slice().sort((a, b) => {
    const aTime = new Date(a?.created_at ?? 0).valueOf()
    const bTime = new Date(b?.created_at ?? 0).valueOf()
    return aTime - bTime
  })

  for (const order of sortedOrders) {
    if (!order?.id) continue

    const saleId = await uuidFrom("shopify-order", order.id)
    saleRows.push(mapOrderToSale(order, saleId, depotId))

    for (const line of order?.line_items ?? []) {
      if (!line?.id || !line?.product_id) continue
      const shopifyProductId = String(line.product_id)
      let productRef = productCache.get(shopifyProductId)
      if (!productRef) {
        const generatedId = await uuidFrom("shopify-product", shopifyProductId)
        productRef = { id: generatedId, prepared: false }
        productCache.set(shopifyProductId, productRef)
      }

      if (!productRef.prepared) {
        productRows.push(mapLineToProduct(line, productRef.id))
        productRef.prepared = true
      }

      saleLineRows.push(await mapLineToSaleLine(order, line, saleId, productRef.id))
    }

    shipmentRows.push(await mapOrderToShipment(order, saleId))
  }

  const lastOrderCreatedAt = saleRows.length
    ? saleRows[saleRows.length - 1]?.sale_date ?? null
    : null

  return { productRows, saleRows, saleLineRows, shipmentRows, lastOrderCreatedAt }
}

function mapOrderToSale(order: any, saleId: string, depotId: DepotId) {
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

async function mapLineToSaleLine(order: any, line: any, saleId: string, productId: string) {
  const lineId = await uuidFrom("shopify-order-line", `${order.id}:${line.id}`)
  const unitPrice = toNumber(line?.price)
  const quantity = toNumber(line?.quantity ?? 0)
  return {
    id: lineId,
    sale_id: saleId,
    product_id: productId,
    pack_id: null,
    product_name: line?.name ?? line?.title ?? "Produit Shopify",
    quantity,
    unit_price: unitPrice,
    total_price: Number((unitPrice * quantity).toFixed(2)),
    created_at: sanitizeDate(order?.created_at) ?? new Date().toISOString(),
  }
}

async function mapOrderToShipment(order: any, saleId: string) {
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

function mapLineToProduct(line: any, productId: string) {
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

async function upsertChunked(
  client: ReturnType<typeof createClient>,
  table: string,
  rows: any[],
  options: { onConflict?: string; ignoreDuplicates?: boolean },
) {
  if (!rows.length) return
  const chunkSize = 50
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize)
    const { error } = await client.from(table).upsert(chunk, options)
    if (error) {
      throw error
    }
  }
}

function cleanString(value: unknown) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function toNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return 0
  const num = Number.parseFloat(String(value))
  return Number.isFinite(num) ? num : 0
}

function resolveOrderCustomerName(order: any) {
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

function mapPaymentMethod(order: any) {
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

function extractShippingFee(order: any) {
  const lines = Array.isArray(order?.shipping_lines) ? order.shipping_lines : []
  if (!lines.length) return 0
  const total = lines.reduce((sum, line) => {
    const amount =
      line?.discounted_price_set?.shop_money?.amount ??
      line?.discounted_price_set?.presentment_money?.amount ??
      line?.price_set?.shop_money?.amount ??
      line?.price_set?.presentment_money?.amount ??
      line?.discounted_price ??
      line?.price ??
      0
    return sum + toNumber(amount)
  }, 0)
  return Number(total.toFixed(2))
}

function extractShippingZone(order: any) {
  const lines = Array.isArray(order?.shipping_lines) ? order.shipping_lines : []
  if (!lines.length) return null
  const first = lines[0]
  return cleanString(first?.title) ?? cleanString(first?.code) ?? cleanString(first?.carrier_identifier) ?? null
}

function extractTrackingNumbers(order: any) {
  const tracking = new Set<string>()
  for (const fulfillment of order?.fulfillments ?? []) {
    if (Array.isArray(fulfillment?.tracking_numbers)) {
      for (const num of fulfillment.tracking_numbers) {
        if (num) tracking.add(String(num))
      }
    } else if (fulfillment?.tracking_number) {
      tracking.add(String(fulfillment.tracking_number))
    }
  }
  return Array.from(tracking)
}

async function uuidFrom(namespace: string, value: string | number) {
  const encoder = new TextEncoder()
  const input = encoder.encode(`${namespace}:${value}`)
  const hashBuffer = await crypto.subtle.digest("SHA-1", input)
  const hash = new Uint8Array(hashBuffer).slice(0, 16)
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
