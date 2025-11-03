import type { DepotConfig, DepotId } from './types'

export const DEPOT_CONFIGS: Record<DepotId, DepotConfig> = {
  sabaya: {
    id: 'sabaya',
    label: 'Sabaya',
    icon: 'inventory_2',
    type: 'wholesale',
    features: ['cart', 'cashRegister', 'documents'],
    requiresContact: true,
    contactCategory: 'Grossistes',
    paymentMethods: ['cash', 'transfer', 'check'],
    color: 'blue',
    description: 'Ventes aux grossistes - Dépôt principal',
  },
  charifa: {
    id: 'charifa',
    label: 'Charifa Beauty',
    icon: 'storefront',
    type: 'retail',
    features: ['cart', 'cashRegister', 'loyalty'],
    requiresContact: false,
    contactCategory: 'E-commerce',
    paymentMethods: ['cash', 'card', 'transfer'],
    color: 'pink',
    description: 'Ventes au salon de beauté',
  },
  consignations: {
    id: 'consignations',
    label: 'Consignations',
    icon: 'assignment_return',
    type: 'consignment',
    features: ['inventory'],
    requiresContact: true,
    contactCategory: 'Consignation',
    paymentMethods: [],
    color: 'amber',
    description: 'Inventaire et déclaration des ventes partenaires',
  },
  shopifyCasa: {
    id: 'shopifyCasa',
    label: 'Shopify Casa',
    icon: 'shopping_bag',
    type: 'ecommerce',
    features: ['readonly', 'sync'],
    requiresContact: false,
    paymentMethods: [],
    color: 'green',
    description: 'Synchronisation des ventes Shopify Casablanca',
  },
  shopifyTetouan: {
    id: 'shopifyTetouan',
    label: 'Shopify Tétouan',
    icon: 'shopping_bag',
    type: 'ecommerce',
    features: ['readonly', 'sync'],
    requiresContact: false,
    paymentMethods: [],
    color: 'teal',
    description: 'Synchronisation des ventes Shopify Tétouan',
  },
}

export const POS_DEPOTS = Object.values(DEPOT_CONFIGS)

export const getDepotConfig = (depotId: DepotId): DepotConfig => {
  return DEPOT_CONFIGS[depotId]
}

export const getDepotColor = (depotId: DepotId): string => {
  const colorMap: Record<string, string> = {
    blue: 'bg-blue-500/80',
    pink: 'bg-pink-500/80',
    amber: 'bg-amber-500/80',
    green: 'bg-green-500/80',
    teal: 'bg-teal-500/80',
  }
  const config = DEPOT_CONFIGS[depotId]
  return colorMap[config.color] || 'bg-slate-500/80'
}

export const getDepotTextColor = (depotId: DepotId): string => {
  const colorMap: Record<string, string> = {
    blue: 'text-blue-600',
    pink: 'text-pink-600',
    amber: 'text-amber-600',
    green: 'text-green-600',
    teal: 'text-teal-600',
  }
  const config = DEPOT_CONFIGS[depotId]
  return colorMap[config.color] || 'text-slate-600'
}

export const getDepotsWithCart = (): DepotConfig[] => {
  return POS_DEPOTS.filter((depot) => depot.features.includes('cart'))
}

export const getDepotsWithCashRegister = (): DepotConfig[] => {
  return POS_DEPOTS.filter((depot) => depot.features.includes('cashRegister'))
}
