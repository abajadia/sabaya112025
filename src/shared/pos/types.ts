// POS Types and Interfaces

export type DepotId = 'sabaya' | 'charifa' | 'consignations' | 'shopifyCasa' | 'shopifyTetouan'

export type DepotType = 'wholesale' | 'retail' | 'consignment' | 'ecommerce'

export type PosFeature = 'cart' | 'cashRegister' | 'documents' | 'loyalty' | 'inventory' | 'readonly' | 'sync'

export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'check' | 'credit'

export type ContactCategory =
  | 'Grossistes'
  | 'E-commerce'
  | 'Consignation'
  | 'Fournisseurs'
  | 'Équipe'
  | 'Beauty'
  | 'Prestataire'

export type CashRegisterStatus = 'open' | 'closed'

export type CashMovementType = 'in' | 'out' | 'sale'

// Product Types
export type StockMap = Record<string, number>

export type ProductStock = {
  total: number
  depots: Record<string, number>
}

export type PackItem = {
  productId: string
  quantity: number
}

export type Product = {
  id: string
  name: string
  shopify_name?: string
  cost?: number
  barcode?: string
  category?: string
  supplier?: string
  price?: number
  image?: string
  alerts?: StockMap
  stock?: ProductStock
  isPack?: boolean
  packItems?: PackItem[]
}

// Cart Types
export type CartLine = {
  product: Product
  quantity: number
  lineDiscountPct?: number
}

// Contact Types
export type Contact = {
  id: string
  full_name: string
  company?: string
  category: string
  phone: string
  email?: string
  role?: string
  ice?: string
  city?: string
  address?: string
  initial_balance_mad?: number
  notes?: string
}

// Sale Types
export type Sale = {
  id: string
  sale_number?: string
  depot_id: DepotId
  contact_id?: string
  subtotal_amount: number
  discount_amount: number
  total_amount: number
  payment_method?: PaymentMethod
  notes?: string
  sale_date: string
  created_by?: string
  created_at: string
  updated_at: string
}

export type SaleLine = {
  id: string
  product_id?: string
  pack_id?: string
  product_name?: string
  quantity: number
  unit_price: number
  total_price: number
  created_at?: string | null
}

export type SaleWithLines = Sale & {
  lines: SaleLine[]
  contact?: Contact
  shipping_fee?: number | null
}

// Cash Register Types
export type CashRegister = {
  id: string
  depot_id: DepotId
  opening_balance: number
  closing_balance?: number
  expected_balance?: number
  actual_balance?: number
  difference?: number
  status: CashRegisterStatus
  opened_at: string
  opened_by?: string
  closed_at?: string
  closed_by?: string
  notes?: string
}

export type CashMovement = {
  id: string
  cash_register_id: string
  type: CashMovementType
  amount: number
  beneficiary?: string | null
  family?: string | null
  description?: string
  reference_id?: string
  created_at: string
  created_by?: string
}

export type CashRegisterWithMovements = CashRegister & {
  movements: CashMovement[]
}

// Depot Configuration Types
export type DepotConfig = {
  id: DepotId
  label: string
  icon: string
  type: DepotType
  features: PosFeature[]
  requiresContact: boolean
  contactCategory?: ContactCategory
  paymentMethods: PaymentMethod[]
  color: string
  description: string
}

// POS Context Types
export type PosContextValue = {
  depot: DepotConfig
  hasCart: boolean
  hasCashRegister: boolean
  hasDocuments: boolean
  hasLoyalty: boolean
  hasInventory: boolean
  isReadonly: boolean
  hasSync: boolean
  requiresContact: boolean
  contactCategory?: ContactCategory
  paymentMethods: PaymentMethod[]
}

// Metrics Types
export type PosMetrics = {
  label: string
  value: string
  accent: string
  icon: string
}

// Consignment Types
export type ConsignmentDeclaration = {
  partner_id: string
  expected_stock: Record<string, number>
  actual_stock: Record<string, number>
  sold_quantities: Record<string, number>
}

export type ConsignmentAllocation = {
  id: string
  contact_id: string
  product_id: string
  source_depot: DepotId
  assigned_quantity: number
  last_inventory_at?: string | null
  created_at: string
  updated_at: string
  created_by?: string | null
  updated_by?: string | null
}

// Shopify Types
export type ShopifyOrder = {
  id: string
  order_number: string
  customer_name?: string
  total_amount: number
  status: string
  synced_at?: string
  created_at: string
}
