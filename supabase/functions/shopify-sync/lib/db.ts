import type { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0"

export async function upsertChunked(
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
