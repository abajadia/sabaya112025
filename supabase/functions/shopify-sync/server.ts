import { serve } from "https://deno.land/std@0.192.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"
import type { DepotId, SyncPayload, SyncStats } from "./types.ts"
import { loadCatalogIndex } from "./lib/catalog.ts"
import { insertSyncLog, finalizeSyncLog } from "./lib/logs.ts"
import { fetchShopifyOrders } from "./lib/shopifyClient.ts"
import { prepareSyncPayload } from "./lib/orders.ts"
import { sanitizeDate, subtractMinutes } from "./lib/utils.ts"
import { upsertChunked } from "./lib/db.ts"
import { SHOPIFY_CASA_HISTORY_START_ISO, SHOPIFY_TETOUAN_HISTORY_START_ISO } from "./shared/core.ts"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

export function startShopifySyncServer(forcedDepot?: DepotId) {
  const SHOP_DOMAIN = (Deno.env.get("SHOPIFY_SHOP_DOMAIN") ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "")
  const SHOP_ACCESS_TOKEN = Deno.env.get("SHOPIFY_ACCESS_TOKEN") ?? ""
  const SHOP_API_VERSION = Deno.env.get("SHOPIFY_API_VERSION") ?? "2025-10"
  const DEFAULT_DEPOT = forcedDepot ?? validateDepot(Deno.env.get("SHOPIFY_DEFAULT_DEPOT") ?? "shopifyCasa")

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

  const depotId = forcedDepot ?? validateDepot(payload.depotId ?? DEFAULT_DEPOT)
  const limit = clampNumber(payload.limit ?? 250, 1, 250)
  let syncLogId: string | null = null
  const startedMs = performance.now()

  try {
    const since = sanitizeDate(payload.since) ?? getDepotHistoryStart(depotId)
    syncLogId = await insertSyncLog(supabase, { depotId, since })

    const orders = await fetchShopifyOrders({
      baseUrl: SHOP_BASE_URL,
      headers: SHOP_HEADERS,
      createdAtMin: subtractMinutes(since, 2),
      limit,
    })

    if (orders.length === 0) {
      const emptyStats: SyncStats = {
        productsPrepared: 0,
        packsPrepared: 0,
        salesPrepared: 0,
        lineItemsPrepared: 0,
        shipmentsPrepared: 0,
        productMatches: 0,
        packMatches: 0,
        unmatchedLines: 0,
        ambiguousLines: 0,
        since,
        lastOrderCreatedAt: null,
      }
      await finalizeSyncLog(supabase, syncLogId, {
        status: "success",
        durationMs: Math.round(performance.now() - startedMs),
        stats: emptyStats,
        message: "Aucune nouvelle commande Shopify.",
      })
      return new Response(
        JSON.stringify({ success: true, stats: emptyStats, message: "Aucune nouvelle commande Shopify.", unmatchedLines: [] }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      )
    }

    const catalogIndex = await loadCatalogIndex(supabase)
    const syncResult = await prepareSyncPayload(orders, depotId, catalogIndex)

    if (syncResult.unmatchedLineDetails.length > 0) {
      console.warn("Shopify sync - lignes non appariées", syncResult.unmatchedLineDetails)
    }

    await upsertChunked(supabase, "products", syncResult.productRows, { onConflict: "id", ignoreDuplicates: true })
    await upsertChunked(supabase, "packs", syncResult.packRows, { onConflict: "id", ignoreDuplicates: true })
    await upsertChunked(supabase, "sales", syncResult.saleRows, { onConflict: "id" })
    await upsertChunked(supabase, "shopify_shipments", syncResult.shipmentRows, { onConflict: "sale_id" })

    const stats: SyncStats = {
      productsPrepared: syncResult.productRows.length,
      packsPrepared: syncResult.packsPrepared,
      salesPrepared: syncResult.saleRows.length,
      lineItemsPrepared: syncResult.lineItemsPrepared,
      shipmentsPrepared: syncResult.shipmentRows.length,
      productMatches: syncResult.matchStats.productMatches,
      packMatches: syncResult.matchStats.packMatches,
      unmatchedLines: syncResult.matchStats.unmatchedLines,
      ambiguousLines: syncResult.matchStats.ambiguousLines,
      since,
      lastOrderCreatedAt: syncResult.lastOrderCreatedAt ?? null,
    }

    await finalizeSyncLog(supabase, syncLogId, {
      status: "success",
      durationMs: Math.round(performance.now() - startedMs),
      stats,
      message: `Sync OK (${syncResult.saleRows.length} ventes)`,
    })

    return new Response(JSON.stringify({ success: true, stats, unmatchedLines: syncResult.unmatchedLineDetails }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  } catch (error) {
    console.error("Shopify sync failed", error)
    await finalizeSyncLog(supabase, syncLogId, {
      status: "error",
      durationMs: Math.round(performance.now() - startedMs),
      error,
    })
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }
  })
}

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

function getDepotHistoryStart(depotId: DepotId) {
  return depotId === "shopifyTetouan" ? SHOPIFY_TETOUAN_HISTORY_START_ISO : SHOPIFY_CASA_HISTORY_START_ISO
}
