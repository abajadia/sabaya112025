import { useMemo } from 'react'
import type { CartLine, Contact, ContactCategory, PaymentMethod } from '@/shared/pos/types'
import { formatFr } from '@/shared/utils/number'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'
import { CartContactSelector } from './CartContactSelector'

type Props = {
  cart: CartLine[]
  discountPct: number
  notes: string
  paymentMethod?: PaymentMethod
  paymentOptions: { id: PaymentMethod; label: string }[]
  onUpdateQuantity: (productId: string, delta: number) => void
  onRemoveLine: (productId: string) => void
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
  discountPct,
  notes,
  paymentMethod,
  paymentOptions,
  onUpdateQuantity,
  onRemoveLine,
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

  const subtotal = useMemo(() => {
    return cart.reduce((sum, line) => sum + (line.product.price || 0) * line.quantity, 0)
  }, [cart])

  const discountAmount = useMemo(() => {
    const pct = Math.min(Math.max(discountPct, 0), 100)
    return subtotal * (pct / 100)
  }, [discountPct, subtotal])

  const total = useMemo(() => {
    return Math.max(0, subtotal - discountAmount)
  }, [subtotal, discountAmount])

  const articleCount = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart])

  function formatCurrency(value: number) {
    return `${formatFr(value, 2)} DH`
  }

  const hasItems = cart.length > 0
  const showContactSelector = contactSelectorEnabled || !!selectedContact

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
              {cart.map((line) => (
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
                              onClick={() => onUpdateQuantity(line.product.id, -1)}
                            >
                              <span className="msr text-[13px]">remove</span>
                            </button>
                            <span className="w-6 text-center font-medium text-slate-700 text-[11px]">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              className="h-5 w-5 rounded-r-lg text-slate-500 transition hover:bg-slate-100/60 flex items-center justify-center"
                              onClick={() => onUpdateQuantity(line.product.id, 1)}
                            >
                              <span className="msr text-[13px]">add</span>
                            </button>
                          </div>
                        </div>
                        <span className="text-[12px] font-semibold text-slate-800 whitespace-nowrap">
                          {formatCurrency((line.product.price || 0) * line.quantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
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
            value={discountPct}
            onChange={(e) => onSetDiscount(Number(e.target.value))}
            className="h-8 w-full rounded-lg border border-slate-300/50 bg-white/80 px-2.5 text-[12px] text-slate-700 outline-none transition focus:border-blue-400 focus:bg-white"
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
          <div className="flex items-center justify-between text-[11px] px-3">
            <span className="text-slate-600">Remise</span>
            <span className="font-medium text-slate-700">−{formatCurrency(discountAmount)}</span>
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
