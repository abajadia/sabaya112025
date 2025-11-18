import type { CartLine, Contact, DepotId } from './types'

type WholesaleProductGroup = 'palette' | 'highlighter'

const WHOLESALE_DEPOTS: DepotId[] = ['sabaya']

const WHOLESALE_PRODUCT_GROUPS: Record<WholesaleProductGroup, string[]> = {
  palette: ['eyeshadow palette'],
  highlighter: ['highlighter silver', 'highlighter rose gold'],
}

const WHOLESALE_DISCOUNT_TIERS = [
  { minTotal: 0, maxTotal: 10000, palettePct: 19, highlighterPct: 22 },
  { minTotal: 10000, maxTotal: 25000, palettePct: 22, highlighterPct: 25 },
  { minTotal: 25000, maxTotal: Number.POSITIVE_INFINITY, palettePct: 25, highlighterPct: 28 },
] as const

export type WholesaleDiscountBreakdown = {
  productId: string
  productName: string
  quantity: number
  unitPrice: number
  discountPct: number
  discountAmount: number
}

export type WholesaleDiscountResult = {
  amount: number
  breakdown: WholesaleDiscountBreakdown[]
  tier?: (typeof WHOLESALE_DISCOUNT_TIERS)[number]
  enabled: boolean
}

type WholesaleDiscountParams = {
  cart: CartLine[]
  contact: Contact | null
  depotId: DepotId
  subtotal?: number
}

function normalize(value?: string | null) {
  return (value || '').trim().toLowerCase()
}

function isWholesaleDepot(depotId: DepotId) {
  return WHOLESALE_DEPOTS.includes(depotId)
}

function isWholesaleContact(contact: Contact | null) {
  if (!contact?.category) return false
  return normalize(contact.category).includes('grossiste')
}

function getProductGroup(name?: string | null): WholesaleProductGroup | null {
  const normalized = normalize(name)
  if (!normalized) return null

  const entries = Object.entries(WHOLESALE_PRODUCT_GROUPS) as [WholesaleProductGroup, string[]][]
  for (const [group, values] of entries) {
    const matches = values.some((value) => normalized === value || normalized.includes(value))
    if (matches) {
      return group
    }
  }
  return null
}

function selectTier(subtotal: number) {
  return (
    WHOLESALE_DISCOUNT_TIERS.find((tier) => subtotal >= tier.minTotal && subtotal < tier.maxTotal) ??
    WHOLESALE_DISCOUNT_TIERS[WHOLESALE_DISCOUNT_TIERS.length - 1]
  )
}

function ensureSubtotal({ subtotal, cart }: { subtotal?: number; cart: CartLine[] }) {
  if (typeof subtotal === 'number' && Number.isFinite(subtotal)) {
    return subtotal
  }
  return cart.reduce((sum, line) => sum + (line.product.price || 0) * line.quantity, 0)
}

export function calculateWholesaleDiscount({
  cart,
  contact,
  depotId,
  subtotal: providedSubtotal,
}: WholesaleDiscountParams): WholesaleDiscountResult {
  if (!isWholesaleDepot(depotId) || !isWholesaleContact(contact) || cart.length === 0) {
    return { amount: 0, breakdown: [], enabled: false }
  }

  const subtotal = ensureSubtotal({ subtotal: providedSubtotal, cart })
  if (!(subtotal > 0)) {
    return { amount: 0, breakdown: [], enabled: false }
  }

  const tier = selectTier(subtotal)
  let amount = 0
  const breakdown: WholesaleDiscountBreakdown[] = []

  cart.forEach((line) => {
    const unitPrice = line.product.price || 0
    if (!(unitPrice > 0) || !(line.quantity > 0)) return

    const group = getProductGroup(line.product.name)
    if (!group) return

    const discountPct = group === 'palette' ? tier.palettePct : tier.highlighterPct
    if (!(discountPct > 0)) return

    const lineDiscount = unitPrice * line.quantity * (discountPct / 100)
    if (!(lineDiscount > 0)) return

    amount += lineDiscount
    breakdown.push({
      productId: line.product.id,
      productName: line.product.name,
      quantity: line.quantity,
      unitPrice,
      discountPct,
      discountAmount: lineDiscount,
    })
  })

  return {
    amount,
    breakdown,
    tier: amount > 0 ? tier : undefined,
    enabled: amount > 0,
  }
}
