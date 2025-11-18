import { supabase } from '@/shared/supabase/client'
import { coerceNumeric } from '@/shared/utils/number'
import type { DepotId, SaleLine, SaleWithLines, Contact } from '@/shared/pos/types'

export type SalesQuery = {
  depotIds: DepotId[]
  limit?: number
  since?: string | null
}

export async function getSalesWithLines({ depotIds, limit = 50, since }: SalesQuery) {
  const query = supabase
    .from('sales')
    .select('*')
    .in('depot_id', depotIds)
    .order('sale_date', { ascending: false })
    .limit(limit)

  if (since) {
    query.gte('sale_date', since)
  }

  const { data: salesData, error: salesError } = await query
  if (salesError) throw salesError
  if (!salesData || salesData.length === 0) return []

  const saleIds = salesData.map((sale) => sale.id)
  const [contactsMap, shipmentsMap] = await Promise.all([
    fetchContacts(salesData),
    fetchShipments(saleIds),
  ])

  const normalized: SaleWithLines[] = salesData.map((sale) => ({
    ...sale,
    lines: normalizeSaleLineItems(sale.line_items, sale.id),
    contact: sale.contact_id ? contactsMap.get(sale.contact_id) : undefined,
    shipping_fee: shipmentsMap.get(sale.id) ?? null,
  }))

  return normalized
}

async function fetchContacts(sales: any[]) {
  const map = new Map<string, Contact>()
  const contactIds = Array.from(
    new Set(sales.map((sale) => sale.contact_id).filter((id): id is string => Boolean(id))),
  )
  if (contactIds.length === 0) return map

  const { data, error } = await supabase
    .from('contacts')
    .select('*')
    .in('id', contactIds)

  if (error) throw error
  for (const contact of data ?? []) {
    map.set(contact.id, contact as Contact)
  }
  return map
}

export function normalizeSaleLineItems(raw: any, saleId?: string): SaleLine[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((line: any, index: number) => {
      const quantity = coerceNumeric(line?.quantity)
      const unitPrice = coerceNumeric(line?.unit_price)
      const totalPrice = coerceNumeric(line?.total_price)
      const id =
        typeof line?.id === 'string' && line.id.trim().length > 0
          ? line.id
          : saleId
            ? `${saleId}-${index}`
            : String(index)
      const createdAt = typeof line?.created_at === 'string' ? line.created_at : null
      return {
        id,
        product_id: line?.product_id ?? undefined,
        pack_id: line?.pack_id ?? undefined,
        product_name: typeof line?.product_name === 'string' ? line.product_name : undefined,
        quantity: quantity ?? 0,
        unit_price: unitPrice ?? 0,
        total_price: typeof totalPrice === 'number' && Number.isFinite(totalPrice) ? totalPrice : (unitPrice ?? 0) * (quantity ?? 0),
        created_at: createdAt ?? null,
      } as SaleLine
    })
    .sort((a, b) => {
      const aTs = a.created_at ?? ''
      const bTs = b.created_at ?? ''
      return aTs.localeCompare(bTs)
    })
}

async function fetchShipments(saleIds: string[]) {
  const map = new Map<string, number | null>()
  if (saleIds.length === 0) return map

  const { data, error } = await supabase
    .from('shopify_shipments')
    .select('sale_id, shipping_fee')
    .in('sale_id', saleIds)

  if (error) throw error
  for (const shipment of data ?? []) {
    const normalizedFee = coerceNumeric(shipment.shipping_fee)
    map.set(shipment.sale_id, normalizedFee)
  }
  return map
}
