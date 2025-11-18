import { cleanString, toNumber } from "./utils.ts"

export function extractShippingFee(order: any) {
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

export function extractShippingZone(order: any) {
  const lines = Array.isArray(order?.shipping_lines) ? order.shipping_lines : []
  if (!lines.length) return null
  const first = lines[0]
  return cleanString(first?.title) ?? cleanString(first?.code) ?? cleanString(first?.carrier_identifier) ?? null
}

export function extractTrackingNumbers(order: any) {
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
