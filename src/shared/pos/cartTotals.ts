import type { CartLine, Contact, DepotId } from './types'
import { calculateWholesaleDiscount } from './discounts'

function clampPercentage(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.min(Math.max(value, 0), 100)
}

export function getLineDiscountPct(line: CartLine) {
  return clampPercentage(line.lineDiscountPct ?? 0)
}

export function getLineDiscountAmount(line: CartLine) {
  const pct = getLineDiscountPct(line)
  if (!(pct > 0)) return 0
  const unitPrice = line.product.price || 0
  if (!(unitPrice > 0)) return 0
  if (!(line.quantity > 0)) return 0
  return unitPrice * line.quantity * (pct / 100)
}

type CartTotalsParams = {
  cart: CartLine[]
  contact: Contact | null
  depotId: DepotId
  manualDiscountPct: number
}

export function computeCartTotals({ cart, contact, depotId, manualDiscountPct }: CartTotalsParams) {
  const subtotal = cart.reduce((sum, line) => sum + (line.product.price || 0) * line.quantity, 0)
  const wholesaleDiscount = calculateWholesaleDiscount({ cart, contact, depotId, subtotal })
  const productDiscountAmount = cart.reduce((sum, line) => sum + getLineDiscountAmount(line), 0)
  const manualBase = Math.max(0, subtotal - wholesaleDiscount.amount - productDiscountAmount)
  const manualPct = clampPercentage(manualDiscountPct)
  const manualDiscountAmount = manualBase * (manualPct / 100)
  const totalDiscountAmount = wholesaleDiscount.amount + productDiscountAmount + manualDiscountAmount
  const total = Math.max(0, subtotal - totalDiscountAmount)

  return {
    subtotal,
    wholesaleDiscount,
    productDiscountAmount,
    manualDiscountAmount,
    manualDiscountBase: manualBase,
    totalDiscountAmount,
    total,
  }
}

export { clampPercentage }
