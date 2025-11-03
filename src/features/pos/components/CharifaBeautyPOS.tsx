import type { Contact, Product } from '@/shared/pos/types'
import { ProductList } from './ProductList'

type Props = {
  selectedContact: Contact | null
  onSelectContact: (contact: Contact | null) => void
  onAddToCart: (product: Product, quantity: number) => void
  searchTerm: string
  onSearchTermChange: (value: string) => void
}

export function CharifaBeautyPOS({
  selectedContact,
  onSelectContact,
  onAddToCart,
  searchTerm,
}: Props) {
  return (
    <div className="space-y-6">
      <ProductList
        depotId="charifa"
        onAddToCart={onAddToCart}
        searchTerm={searchTerm}
      />
    </div>
  )
}
