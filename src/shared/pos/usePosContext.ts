import { useMemo } from 'react'
import type { DepotId, PosContextValue } from './types'
import { getDepotConfig } from './posConfig'

export function usePosContext(depotId: DepotId): PosContextValue {
  const depot = getDepotConfig(depotId)

  return useMemo(() => {
    const hasCart = depot.features.includes('cart')
    const hasCashRegister = depot.features.includes('cashRegister')
    const hasDocuments = depot.features.includes('documents')
    const hasLoyalty = depot.features.includes('loyalty')
    const hasInventory = depot.features.includes('inventory')
    const isReadonly = depot.features.includes('readonly')
    const hasSync = depot.features.includes('sync')

    return {
      depot,
      hasCart,
      hasCashRegister,
      hasDocuments,
      hasLoyalty,
      hasInventory,
      isReadonly,
      hasSync,
      requiresContact: depot.requiresContact,
      contactCategory: depot.contactCategory,
      paymentMethods: depot.paymentMethods,
    }
  }, [depot])
}
