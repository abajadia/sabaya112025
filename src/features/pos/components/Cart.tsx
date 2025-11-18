import { useEffect, useMemo, useState } from 'react'
import type { CartLine, Contact, ContactCategory, DepotId, PaymentMethod } from '@/shared/pos/types'
import { formatFr } from '@/shared/utils/number'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import type { WholesaleDiscountBreakdown } from '@/shared/pos/discounts'
import { computeCartTotals, getLineDiscountAmount, getLineDiscountPct, clampPercentage } from '@/shared/pos/cartTotals'
import { CartContactSelector } from './CartContactSelector'

type Props = {
  cart: CartLine[]
  depotId: DepotId
  discountPct: number
  notes: string
  paymentMethod?: PaymentMethod
  paymentOptions: { id: PaymentMethod; label: string }[]
  onUpdateQuantity: (productId: string, quantity: number) => void
  onRemoveLine: (productId: string) => void
  onSetLineDiscount: (productId: string, pct: number | null) => void
  onSetDiscount: (pct: number) => void
  onSetNotes: (notes: string) => void
  onSetPaymentMethod: (method: PaymentMethod) => void
  onClearCart: () => void
  onCheckout: () => void
  selectedContact: Contact | null
  onSelectContact: (contact: Contact | null) => void
  contactCategory?: ContactCategory
  contactSelectorEnabled?: boolean
  contactRequired?: boolean
}

export function Cart({
  cart,
  depotId,
  discountPct,
  notes,
  paymentMethod,
  paymentOptions,
  onUpdateQuantity,
  onRemoveLine,
  onSetLineDiscount,
  onSetDiscount,
  onSetNotes,
  onSetPaymentMethod,
  onClearCart,
  onCheckout,
  selectedContact,
  onSelectContact,
  contactCategory,
  contactSelectorEnabled = false,
  contactRequired = false,
}: Props) {
  const cartScrollbar = useMacScrollbar({ dependencies: [cart, discountPct, notes] })
  const [quantityInputs, setQuantityInputs] = useState<Record<string, string>>({})
  const [editingProductId, setEditingProductId] = useState<string | null>(null)

  const [lineDiscountInputs, setLineDiscountInputs] = useState<Record<string, string>>({})
  const [editingDiscountProductId, setEditingDiscountProductId] = useState<string | null>(null)
  const [manualDiscountInput, setManualDiscountInput] = useState<string>(() => String(discountPct ?? 0))
  const [manualDiscountFocused, setManualDiscountFocused] = useState(false)

  const cartTotals = useMemo(
    () => computeCartTotals({ cart, contact: selectedContact, depotId, manualDiscountPct: discountPct }),
    [cart, selectedContact, depotId, discountPct]
  )

  const { subtotal, wholesaleDiscount, productDiscountAmount, manualDiscountAmount, totalDiscountAmount, total } =
    cartTotals

  const wholesaleDiscountDetails = useMemo(() => {
    if (!wholesaleDiscount.breakdown.length) return ''
    return wholesaleDiscount.breakdown
      .map(
        (entry) =>
          `${entry.productName} ×${entry.quantity} — ${entry.discountPct}% (−${formatFr(entry.discountAmount, 2)} DH)`
      )
      .join('\n')
  }, [wholesaleDiscount.breakdown])

  const wholesaleDiscountByProductId = useMemo(() => {
    return wholesaleDiscount.breakdown.reduce<Record<string, WholesaleDiscountBreakdown>>((acc, entry) => {
      acc[entry.productId] = entry
      return acc
    }, {})
  }, [wholesaleDiscount.breakdown])

  const articleCount = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart])

  function formatCurrency(value: number) {
    return `${formatFr(value, 2)} DH`
  }

  function formatPercent(value: number) {
    const decimals = Number.isInteger(value) ? 0 : 1
    return formatFr(value, decimals)
  }

  const hasItems = cart.length > 0
  const showContactSelector = contactSelectorEnabled || !!selectedContact

  useEffect(() => {
    setQuantityInputs((prev) => {
      let changed = false
      const next: Record<string, string> = { ...prev }
      const productIds = new Set(cart.map((line) => line.product.id))
      Object.keys(next).forEach((productId) => {
        if (!productIds.has(productId)) {
          delete next[productId]
          changed = true
        }
      })
      cart.forEach((line) => {
        const key = line.product.id
        if (editingProductId === key) return
        const quantityString = String(line.quantity)
        if (next[key] !== quantityString) {
          next[key] = quantityString
          changed = true
        }
      })
      return changed ? next : prev
    })
  }, [cart, editingProductId])

  function handleQuantityInput(productId: string, value: string) {
    setQuantityInputs((prev) => ({ ...prev, [productId]: value }))
    if (!value.trim()) return
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) return
    const nextQuantity = Math.max(1, Math.round(parsed))
    onUpdateQuantity(productId, nextQuantity)
  }

  function handleQuantityFocus(productId: string) {
    setEditingProductId(productId)
  }

  function handleQuantityBlur(productId: string) {
    const line = cart.find((item) => item.product.id === productId)
    setEditingProductId((current) => (current === productId ? null : current))
    if (!line) {
      setQuantityInputs((prev) => {
        if (!(productId in prev)) return prev
        const next = { ...prev }
        delete next[productId]
        return next
      })
      return
    }
    setQuantityInputs((prev) => {
      const currentValue = prev[productId]
      const next = { ...prev }
      if (!currentValue || !currentValue.trim()) {
        next[productId] = String(line.quantity)
        return next
      }
      const parsed = Number(currentValue)
      if (!Number.isFinite(parsed)) {
        next[productId] = String(line.quantity)
        return next
      }
      const normalizedQuantity = Math.max(1, Math.round(parsed))
      if (normalizedQuantity !== line.quantity) {
        onUpdateQuantity(productId, normalizedQuantity)
      }
      next[productId] = String(normalizedQuantity)
      return next
    })
  }

  useEffect(() => {
    setLineDiscountInputs((prev) => {
      let changed = false
      const next: Record<string, string> = { ...prev }
      const productIds = new Set(cart.map((line) => line.product.id))
      Object.keys(next).forEach((productId) => {
        if (!productIds.has(productId)) {
          delete next[productId]
          changed = true
        }
      })
      cart.forEach((line) => {
        const key = line.product.id
        if (editingDiscountProductId === key) return
        const pct = getLineDiscountPct(line)
        const value = pct > 0 ? String(pct) : ''
        if (next[key] !== value) {
          next[key] = value
          changed = true
        }
      })
      return changed ? next : prev
    })
  }, [cart, editingDiscountProductId])

  useEffect(() => {
    if (manualDiscountFocused) return
    setManualDiscountInput((discountPct ?? 0).toString())
  }, [discountPct, manualDiscountFocused])

  function handleLineDiscountInput(productId: string, value: string) {
    setLineDiscountInputs((prev) => ({ ...prev, [productId]: value }))
  }

  function handleLineDiscountFocus(productId: string) {
    setEditingDiscountProductId(productId)
  }

  function handleLineDiscountBlur(productId: string) {
    setEditingDiscountProductId((current) => (current === productId ? null : current))
    setLineDiscountInputs((prev) => {
      const currentValue = prev[productId]
      const next = { ...prev }
      if (!currentValue || !currentValue.trim()) {
        next[productId] = ''
        onSetLineDiscount(productId, null)
        return next
      }
      const parsed = Number(currentValue)
      if (!Number.isFinite(parsed)) {
        next[productId] = ''
        onSetLineDiscount(productId, null)
        return next
      }
      const normalized = clampPercentage(parsed)
      if (!(normalized > 0)) {
        next[productId] = ''
        onSetLineDiscount(productId, null)
        return next
      }
      const normalizedString = String(normalized)
      next[productId] = normalizedString
      onSetLineDiscount(productId, normalized)
      return next
    })
  }

  function handleManualDiscountChange(value: string) {
    setManualDiscountInput(value)
    if (!value.trim()) {
      onSetDiscount(0)
      return
    }
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) return
    onSetDiscount(clampPercentage(parsed))
  }

  function handleManualDiscountFocus() {
    setManualDiscountFocused(true)
  }

  function handleManualDiscountBlur() {
    setManualDiscountFocused(false)
    setManualDiscountInput((current) => {
      if (!current.trim()) {
        onSetDiscount(0)
        return ''
      }
      const parsed = Number(current)
      if (!Number.isFinite(parsed)) {
        onSetDiscount(0)
        return '0'
      }
      const normalized = clampPercentage(parsed)
      onSetDiscount(normalized)
      return String(normalized)
    })
  }

  return (
    <div className="flex flex-col">
      <header className="mb-4">
        <h3 className="text-[12px] font-medium text-slate-600 flex items-center gap-1.5">
          <span className="msr text-[14px] text-slate-500">shopping_cart</span>
          Panier ({articleCount} {articleCount <= 1 ? 'article' : 'articles'})
        </h3>
      </header>

      {showContactSelector ? (
        <div className="mb-3">
          <CartContactSelector
            selectedContact={selectedContact}
            onSelectContact={onSelectContact}
            category={contactCategory}
            required={contactRequired}
          />
        </div>
      ) : null}

      {hasItems ? (
        <div className="relative">
          <div
            ref={cartScrollbar.scrollRef}
            className="slim-scrollbar overflow-y-auto pb-2 pr-1"
            onScroll={cartScrollbar.handleScroll}
          >
            <div className="space-y-2.5">
              {cart.map((line) => {
                const lineWholesaleDiscount = wholesaleDiscountByProductId[line.product.id]
                const manualLineDiscountPct = getLineDiscountPct(line)
                const manualLineDiscountAmount = getLineDiscountAmount(line)
                const discountInputValue =
                  lineDiscountInputs[line.product.id] ?? (manualLineDiscountPct ? String(manualLineDiscountPct) : '')
                const isWholesaleLine = Boolean(lineWholesaleDiscount)
                const isEditingLineDiscount = editingDiscountProductId === line.product.id
                return (
                  <div
                    key={line.product.id}
                    className="rounded-xl border border-white/50 bg-white/65 px-1.5 py-1.5 backdrop-blur transition-colors hover:bg-white/75"
                  >
                    <div className="flex gap-2.5 items-center">
                      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-slate-100/80 ring-1 ring-white/60 shadow-sm flex items-center justify-center">
                        {line.product.image ? (
                          <img
                            src={line.product.image}
                            alt={line.product.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="msr text-[18px] text-slate-400">inventory_2</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-1 items-center gap-1.5 truncate">
                            <span
                              className="text-[12px] font-medium text-slate-800 truncate"
                              title={line.product.name}
                            >
                              {line.product.name}
                            </span>
                            {line.product.isPack ? (
                              <span className="inline-flex shrink-0 items-center rounded-full bg-purple-50 px-2 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-purple-600">
                                Pack
                              </span>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            className="msr text-[15px] text-slate-400 transition-colors hover:text-rose-500"
                            onClick={() => onRemoveLine(line.product.id)}
                            aria-label={`Retirer ${line.product.name}`}
                          >
                            close
                          </button>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <div className="flex items-center rounded-lg border border-slate-300/60 bg-white/85 text-[11px] shadow-sm">
                              <button
                                type="button"
                                className="h-5 w-5 rounded-l-lg text-slate-500 transition hover:bg-slate-100/60 flex items-center justify-center"
                                onClick={() => onUpdateQuantity(line.product.id, line.quantity - 1)}
                              >
                                <span className="msr text-[13px]">remove</span>
                              </button>
                              <input
                                type="number"
                                min={1}
                                step={1}
                                inputMode="numeric"
                                aria-label={`Quantité pour ${line.product.name}`}
                                className="h-5 w-9 appearance-none bg-transparent text-center text-[11px] font-medium text-slate-700 input-no-spinner focus:outline-none focus:ring-1 focus:ring-slate-400"
                              value={quantityInputs[line.product.id] ?? String(line.quantity)}
                              onChange={(event) => handleQuantityInput(line.product.id, event.target.value)}
                              onFocus={() => handleQuantityFocus(line.product.id)}
                              onBlur={() => handleQuantityBlur(line.product.id)}
                              />
                              <button
                                type="button"
                                className="h-5 w-5 rounded-r-lg text-slate-500 transition hover:bg-slate-100/60 flex items-center justify-center"
                                onClick={() => onUpdateQuantity(line.product.id, line.quantity + 1)}
                              >
                                <span className="msr text-[13px]">add</span>
                              </button>
                            </div>
                            {isWholesaleLine ? (
                              <span
                                className="inline-flex items-center rounded-full bg-emerald-50/90 px-2 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-emerald-600 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.25)]"
                                title={`Remise grossiste −${formatPercent(lineWholesaleDiscount.discountPct)}% (−${formatCurrency(lineWholesaleDiscount.discountAmount)})`}
                              >
                                −{formatPercent(lineWholesaleDiscount.discountPct)}%
                              </span>
                            ) : isEditingLineDiscount || !manualLineDiscountPct ? (
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={0.5}
                                placeholder="−%"
                                value={discountInputValue}
                                onChange={(event) => handleLineDiscountInput(line.product.id, event.target.value)}
                                onFocus={() => handleLineDiscountFocus(line.product.id)}
                                onBlur={() => handleLineDiscountBlur(line.product.id)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault()
                                    event.currentTarget.blur()
                                  }
                                }}
                                autoFocus={isEditingLineDiscount}
                                className="h-5 w-12 rounded-lg border border-slate-300/60 bg-white/85 px-1 text-center text-[10px] font-semibold uppercase tracking-[0.05em] text-blue-600 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white input-no-spinner"
                              />
                            ) : (
                              <button
                                type="button"
                                className="inline-flex items-center rounded-full bg-blue-50/90 px-2 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-blue-600 shadow-[inset_0_0_0_1px_rgba(59,130,246,0.25)] transition hover:bg-blue-50"
                                title={`Remise personnalisée −${formatPercent(manualLineDiscountPct)}% (−${formatCurrency(manualLineDiscountAmount)})`}
                                onClick={() => setEditingDiscountProductId(line.product.id)}
                              >
                                −{formatPercent(manualLineDiscountPct)}%
                              </button>
                            )}
                          </div>
                          <span className="text-[12px] font-semibold text-slate-800 whitespace-nowrap">
                            {formatCurrency((line.product.price || 0) * line.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {cartScrollbar.scrollMetrics.canScroll ? (
            <div
              ref={cartScrollbar.trackRef}
              className="pointer-events-none absolute inset-y-2 right-[-3px] flex w-6 justify-center"
              onPointerEnter={cartScrollbar.handleTrackPointerEnter}
              onPointerLeave={cartScrollbar.handleTrackPointerLeave}
            >
              <div
                className={`pointer-events-auto w-1.5 rounded-full bg-slate-900/35 transition-opacity duration-150 ${
                  cartScrollbar.draggingScrollbar ? 'cursor-grabbing' : 'cursor-grab'
                }`}
                style={{
                  height: `${cartScrollbar.scrollMetrics.thumbHeight}px`,
                  transform: `translateY(${cartScrollbar.scrollMetrics.thumbTop}px)`,
                  opacity:
                    cartScrollbar.scrollMetrics.canScroll &&
                    (cartScrollbar.scrollbarActive ||
                      cartScrollbar.hoveringScrollbar ||
                      cartScrollbar.draggingScrollbar)
                      ? 1
                      : 0,
                }}
                onPointerDown={cartScrollbar.handleThumbPointerDown}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex flex-col gap-4">
        <div>
          <label className="text-[11px] font-medium text-slate-600 block mb-1.5">
            Remise (%)
          </label>
          <input
            type="number"
            min={0}
            max={100}
            value={manualDiscountInput}
            onChange={(e) => handleManualDiscountChange(e.target.value)}
            onFocus={handleManualDiscountFocus}
            onBlur={handleManualDiscountBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            className="input-no-spinner h-8 w-full rounded-lg border border-slate-300/50 bg-white/80 px-2.5 text-[12px] text-slate-700 outline-none transition focus:border-blue-400 focus:bg-white"
          />
        </div>

        <div>
          <label className="text-[11px] font-medium text-slate-600 block mb-1.5">
            Commentaire
          </label>
          <textarea
            value={notes}
            onChange={(e) => onSetNotes(e.target.value)}
            placeholder="Note sur cette vente..."
            rows={2}
            className="w-full rounded-lg border border-slate-300/50 bg-white/80 px-2.5 py-2 text-[12px] text-slate-700 outline-none transition focus:border-blue-400 focus:bg-white resize-none"
          />
        </div>

        <div className="space-y-2 rounded-lg border border-slate-300/50 bg-white/80 py-3">
          <div className="flex items-center justify-between text-[11px] px-3">
            <span className="text-slate-600">Sous-total</span>
            <span className="font-medium text-slate-700">{formatCurrency(subtotal)}</span>
          </div>
          {wholesaleDiscount.amount > 0 ? (
            <div
              className="flex items-center justify-between text-[11px] px-3 text-emerald-600"
              title={wholesaleDiscountDetails || undefined}
            >
              <span>Remise grossiste</span>
              <span className="font-medium">−{formatCurrency(wholesaleDiscount.amount)}</span>
            </div>
          ) : null}
          {productDiscountAmount > 0 ? (
            <div className="flex items-center justify-between text-[11px] px-3 text-blue-600">
              <span>Remise produit</span>
              <span className="font-medium">−{formatCurrency(productDiscountAmount)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between text-[11px] px-3">
            <span className="text-slate-600">Remise manuelle</span>
            <span className="font-medium text-slate-700">−{formatCurrency(manualDiscountAmount)}</span>
          </div>
          <div className="pt-2 mt-2 border-t border-slate-200/50 flex items-center justify-between text-[12px] font-semibold text-slate-900 px-3">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
        </div>

        {paymentOptions.length > 0 && (
          <div>
            <label className="text-[11px] font-medium text-slate-600 block mb-1.5">
              Mode de paiement
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {paymentOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onSetPaymentMethod(option.id)}
                  className={`flex-1 min-w-[70px] rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    paymentMethod === option.id
                      ? 'border-blue-400/50 bg-blue-50/80 text-blue-600'
                      : 'border-slate-300/50 bg-white/80 text-slate-600 hover:bg-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="flex-1 rounded-lg border border-slate-300/50 bg-white/80 px-3 py-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-slate-600">Total à encaisser</span>
              <span className="font-semibold text-slate-800">{formatCurrency(total)}</span>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg border border-rose-300/50 bg-rose-50/80 px-3 py-2.5 text-[12px] font-medium text-rose-600 transition hover:bg-rose-50"
            onClick={onClearCart}
          >
            <span className="msr text-[15px]">delete</span>
          </button>
        </div>

        <button
          type="button"
          className="w-full rounded-lg bg-emerald-500 py-3 text-[13px] font-semibold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-emerald-500"
          disabled={cart.length === 0}
          onClick={onCheckout}
        >
          Encaisser
        </button>
      </div>
    </div>
  )
}
