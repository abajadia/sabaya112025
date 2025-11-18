import type { Contact, Product } from '@/shared/pos/types'
import { ProductList } from './ProductList'

type Props = {
  selectedContact: Contact | null
  onSelectContact: (contact: Contact | null) => void
  onAddToCart: (product: Product, quantity: number) => void
  searchTerm: string
  onSearchTermChange: (value: string) => void
  stockRefreshKey?: number
}

export function SabayaPOS({
  selectedContact,
  onSelectContact,
  onAddToCart,
  searchTerm,
  stockRefreshKey,
}: Props) {
  return (
    <div className="space-y-6">
      <ProductList
        depotId="sabaya"
        onAddToCart={onAddToCart}
        searchTerm={searchTerm}
        refreshKey={stockRefreshKey}
      />
    </div>
  )
}
