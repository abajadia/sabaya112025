export type ShopifyFetchOptions = {
  baseUrl: string
  headers: Record<string, string>
  createdAtMin?: string
  limit: number
}

export async function fetchShopifyOrders(options: ShopifyFetchOptions) {
  const orders: any[] = []
  let url = new URL("orders.json", options.baseUrl)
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
    const res = await fetch(url.toString(), { headers: options.headers })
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
