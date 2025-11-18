import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"
import type { SyncStats } from "../types.ts"

export async function insertSyncLog(
  client: ReturnType<typeof createClient>,
  params: { depotId: string; since: string | null },
) {
  try {
    const startedAt = new Date().toISOString()
    const { data, error } = await client
      .from("shopify_sync_logs")
      .insert({
        started_at: startedAt,
        depot_id: params.depotId,
        since: params.since,
      })
      .select("id")
      .maybeSingle()
    if (error) throw error
    return data?.id ?? null
  } catch (error) {
    console.warn("Unable to insert shopify_sync_logs entry", error)
    return null
  }
}

export async function finalizeSyncLog(
  client: ReturnType<typeof createClient>,
  logId: string | null,
  options: { status: "success" | "error"; stats?: SyncStats; message?: string; durationMs?: number; error?: unknown },
) {
  if (!logId) return
  try {
    const payload: Record<string, unknown> = {
      completed_at: new Date().toISOString(),
      message: options.message ?? null,
      duration_ms: options.durationMs ?? null,
    }
    if (options.status === "success" && options.stats) {
      payload.orders_processed = options.stats.salesPrepared
      payload.sales_upserted = options.stats.salesPrepared
      payload.line_items_embedded = options.stats.lineItemsPrepared
      payload.shipments_upserted = options.stats.shipmentsPrepared
      payload.product_matches = options.stats.productMatches
      payload.pack_matches = options.stats.packMatches
      payload.unmatched_lines = options.stats.unmatchedLines
      payload.ambiguous_lines = options.stats.ambiguousLines
      payload.errors = null
    } else if (options.status === "error") {
      payload.errors = { message: options.error instanceof Error ? options.error.message : String(options.error) }
    }
    const { error } = await client.from("shopify_sync_logs").update(payload).eq("id", logId)
    if (error) throw error
  } catch (error) {
    console.warn("Unable to finalize shopify_sync_logs entry", error)
  }
}
