import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHOPIFY_DEPOT_CASA,
  SHOPIFY_DEPOT_TETOUAN,
  resolveShopifyDepot,
  hasFractionalShippingFee,
  normalizeShopifyLabel,
  generateLabelCandidates,
  isLikelyPack,
} from '../shared/shopify/core.js'

const cutoffIso = '2025-11-10T13:00:00+01:00'
const beforeCutoff = '2025-11-09T10:00:00Z'

test('resolveShopifyDepot falls back to Casa before cutoff', () => {
  const depot = resolveShopifyDepot({ shippingFee: 0.99, createdAt: beforeCutoff })
  assert.equal(depot, SHOPIFY_DEPOT_CASA)
})

test('resolveShopifyDepot uses fractional shipping for Tétouan', () => {
  const depot = resolveShopifyDepot({ shippingFee: 12.45, createdAt: cutoffIso })
  assert.equal(depot, SHOPIFY_DEPOT_TETOUAN)
})

test('resolveShopifyDepot uses Casa for integer shipping', () => {
  const depot = resolveShopifyDepot({ shippingFee: 20, createdAt: cutoffIso })
  assert.equal(depot, SHOPIFY_DEPOT_CASA)
})

test('resolveShopifyDepot defaults to Casa when shipping fee missing', () => {
  const depot = resolveShopifyDepot({ shippingFee: null, createdAt: cutoffIso, fallbackDepot: SHOPIFY_DEPOT_TETOUAN })
  assert.equal(depot, SHOPIFY_DEPOT_CASA)
})

test('hasFractionalShippingFee detects cents', () => {
  assert.equal(hasFractionalShippingFee(10.01), true)
  assert.equal(hasFractionalShippingFee(10), false)
})

test('normalizeShopifyLabel sanitizes text', () => {
  const result = normalizeShopifyLabel('  Sérénité Pack!!! ')
  assert.equal(result, 'serenite pack')
})

test('generateLabelCandidates produces tight version', () => {
  const labels = generateLabelCandidates('Pack Sabaya')
  const sorted = [...labels].sort()
  assert.deepEqual(sorted, ['pack sabaya', 'packsabaya'])
})

test('isLikelyPack identifies pack-ish products', () => {
  assert.equal(isLikelyPack({ title: 'Coffret Sérénité' }), true)
  assert.equal(isLikelyPack({ title: 'Gel Douche' }), false)
})
