import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { NumberInput } from '@/shared/components/NumberInput'
import { Select, type Option } from '@/shared/components/Select'
import { formatFr } from '@/shared/utils/number'
import { supabase } from '@/shared/supabase/client'
import type { Contact, PaymentMethod, SaleLine, SaleWithLines } from '@/shared/pos/types'
import { useMacScrollbar } from '@/shared/hooks/useMacScrollbar'

type Props = {
  open: boolean
  openSignal?: number
  onClose: () => void
}

type SourceMode = 'sale' | 'blank'

type InvoiceLine = {
  id: string
  productId?: string | null
  description: string
  quantity: number
  unitPrice: number
  taxRate: number
  lockedFromSale?: boolean
}

type InvoiceDraft = {
  invoiceNumber: string
  issueDate: string
  dueDate: string
  paymentTerms: string
  currency: string
  clientName: string
  clientCompany?: string
  clientAddress: string
  clientEmail: string
  clientPhone: string
  clientIce: string
  lines: InvoiceLine[]
  notes: string
  sourceSaleId?: string
  sourceSaleNumber?: string
  sourcePaymentMethod?: string
  saleDate?: string
  discountAmount?: number
  signatureImage: string
  stampImage: string
}

type InvoiceImageField = 'signatureImage' | 'stampImage'

type CatalogProduct = {
  id: string
  name: string
  price: number | null
}

const COMPANY_INFO = {
  name: 'Charifa Beauty',
  legalForm: 'SARL',
  address: 'AV MED EL KHARRAZ ZKT D N°7',
  city: 'TETOUAN',
  country: 'Maroc',
  ice: '003023795000010',
  taxId: '51406113',
  rcNumber: '31089',
  phone: '+212772290000',
  email: 'contact@charifabeauty.com',
  accountHolder: 'Charifa Beauty',
  accountNumber: '230040004110000014',
}

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  card: 'Carte bancaire',
  transfer: 'Virement',
  check: 'Chèque',
  credit: 'Crédit',
}

const MAD = 'MAD'

const SECTION_TITLE_CLASS =
  'inline-flex w-fit items-center justify-center rounded-full bg-emerald-500 px-3.5 py-1 text-[9.915px] font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.2)] mx-auto'

type StepIndex = 0 | 1 | 2

const A4_WIDTH_MM = 210
const A4_HEIGHT_MM = 297
const MM_TO_PX = 3.7795275591
const A4_WIDTH_PX = Math.round(A4_WIDTH_MM * MM_TO_PX)
const A4_HEIGHT_PX = Math.round(A4_HEIGHT_MM * MM_TO_PX)
const INVOICE_PREVIEW_SCALE = 0.33
const PREVIEW_ZOOM_SCALE = 0.85
const PREVIEW_ZOOM_CURSOR =
  "url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%2024%2024%27%20width%3D%2724%27%20height%3D%2724%27%20fill%3D%27none%27%20stroke%3D%27rgba%2830%2C41%2C59%2C0.65%29%27%20stroke-width%3D%272%27%20stroke-linecap%3D%27round%27%20stroke-linejoin%3D%27round%27%3E%3Ccircle%20cx%3D%2711%27%20cy%3D%2711%27%20r%3D%275.5%27%2F%3E%3Cline%20x1%3D%2716.5%27%20y1%3D%2716.5%27%20x2%3D%2722%27%20y2%3D%2722%27%2F%3E%3C%2Fsvg%3E\") 12 12, zoom-in"

const STEP_METADATA: Array<{ title: string; subtitle: string }> = [
  {
    title: 'Étape 1',
    subtitle: 'Informations & Client',
  },
  {
    title: 'Étape 2',
    subtitle: 'Détails & Notes',
  },
  {
    title: 'Étape 3',
    subtitle: 'Prévisualisation',
  },
]

function UploadIcon({ className = 'h-6 w-6 text-slate-300' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 16.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5" />
      <path d="M12 15V4.5" />
      <path d="m8.5 8.5 3.5-4 3.5 4" />
    </svg>
  )
}

function CloseIcon({ className = 'h-3.5 w-3.5 text-slate-400' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M5 5l10 10" />
      <path d="M15 5 5 15" />
    </svg>
  )
}

function ArrowIcon({
  direction,
  className = 'h-3 w-3 text-slate-500',
}: {
  direction: 'left' | 'right'
  className?: string
}) {
  const d = direction === 'left' ? 'M12.5 5L7.5 10l5 5' : 'M7.5 5l5 5-5 5'
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

function createLineId() {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID()
    }
  } catch {}
  return `line-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 8)}`
}

function toInputDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date)
  copy.setDate(copy.getDate() + days)
  return copy
}

function generateInvoiceNumber(seed?: string) {
  const now = new Date()
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`
  const cleaned = seed ? seed.replace(/[^A-Za-z0-9]/g, '').slice(-5) : ''
  const suffix = cleaned || Math.floor(Math.random() * 10000).toString().padStart(4, '0')
  return `CB-${datePart}-${suffix.toUpperCase()}`
}

function createDefaultLine(): InvoiceLine {
  return {
    id: createLineId(),
    productId: null,
    description: '',
    quantity: 1,
    unitPrice: 0,
    taxRate: 20,
    lockedFromSale: false,
  }
}

function createEmptyInvoice(): InvoiceDraft {
  const today = new Date()
  return {
    invoiceNumber: generateInvoiceNumber(),
    issueDate: toInputDate(today),
    dueDate: toInputDate(addDays(today, 30)),
    paymentTerms: 'Paiement à réception',
    currency: MAD,
    clientName: '',
    clientCompany: '',
    clientAddress: '',
    clientEmail: '',
    clientPhone: '',
    clientIce: '',
    lines: [createDefaultLine()],
    notes: '',
    signatureImage: '',
    stampImage: '',
  }
}

function makeInvoiceFromSale(sale: SaleWithLines): InvoiceDraft {
  const saleDate = sale.sale_date ? new Date(sale.sale_date) : new Date()
  const contact = sale.contact

  const lines: InvoiceLine[] = sale.lines.map((line) => {
    const rawQuantity = Number(line.quantity)
    const quantity = Number.isFinite(rawQuantity) && rawQuantity !== 0 ? rawQuantity : 1
    let unitPrice: number
    const rawUnitPrice = Number(line.unit_price)
    if (Number.isFinite(rawUnitPrice)) {
      unitPrice = rawUnitPrice
    } else if (quantity) {
      unitPrice = Number(line.total_price ?? 0) / quantity
    } else {
      unitPrice = 0
    }
    return {
      id: createLineId(),
      productId: line.product_id ?? null,
      description: (line.product_name || 'Article').trim(),
      quantity: quantity || 1,
      unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
      taxRate: 20,
      lockedFromSale: true,
    }
  })

  if (sale.discount_amount && Number(sale.discount_amount) !== 0) {
    lines.push({
      id: createLineId(),
      productId: null,
      description: 'Remise commerciale',
      quantity: 1,
      unitPrice: -Math.abs(Number(sale.discount_amount)),
      taxRate: 0,
      lockedFromSale: true,
    })
  }

  if (!lines.length) lines.push(createDefaultLine())

  const contactName =
    contact?.full_name?.trim() ||
    contact?.company?.trim() ||
    (contact ? `Client ${contact.id.slice(0, 5)}` : 'Client')

  return {
    invoiceNumber: generateInvoiceNumber(sale.sale_number || sale.id),
    issueDate: toInputDate(saleDate),
    dueDate: toInputDate(addDays(saleDate, 30)),
    paymentTerms: sale.payment_method
      ? `Paiement ${PAYMENT_LABELS[sale.payment_method] || sale.payment_method}`
      : 'Paiement à réception',
    currency: MAD,
    clientName: contactName,
    clientCompany: contact?.company?.trim() || '',
    clientAddress: '',
    clientEmail: contact?.email?.trim() || '',
    clientPhone: contact?.phone?.trim() || '',
    clientIce: contact?.ice?.trim() || '',
    lines,
    notes: sale.notes?.trim() || '',
    sourceSaleId: sale.id,
    sourceSaleNumber: sale.sale_number?.trim() || sale.id,
    sourcePaymentMethod: sale.payment_method ? PAYMENT_LABELS[sale.payment_method] : undefined,
    saleDate: sale.sale_date,
    discountAmount: Number(sale.discount_amount) || undefined,
    signatureImage: '',
    stampImage: '',
  }
}

function formatDateForDisplay(value?: string) {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(parsed)
}

function formatIsoInput(value?: string) {
  if (!value) return ''
  if (value.includes('T')) return value.slice(0, 10)
  if (value.length >= 10) return value.slice(0, 10)
  return value
}

function parseIsoDate(value?: string) {
  const iso = formatIsoInput(value)
  if (!iso) return null
  const [yearStr, monthStr, dayStr] = iso.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  return new Date(year, month - 1, day)
}


function formatDateDisplay(value?: string) {
  const parsed = parseIsoDate(value)
  if (!parsed) return 'Choisir'
  return parsed.toLocaleDateString('fr-FR')
}

function addMonths(date: Date, amount: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), 1)
  next.setMonth(next.getMonth() + amount)
  return next
}

function buildCalendarDays(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const startOffset = (firstDay.getDay() + 6) % 7
  const start = new Date(firstDay)
  start.setDate(firstDay.getDate() - startOffset)
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start)
    day.setDate(start.getDate() + index)
    return day
  })
}

function isSameDay(left: Date | null, right: Date | null) {
  if (!left || !right) return false
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

type DatePickerFieldProps = {
  label: string
  value?: string
  onChange: (value: string) => void
  popoverContainerRef?: RefObject<HTMLElement>
}

function DatePickerField({ label, value, onChange, popoverContainerRef }: DatePickerFieldProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const selectedDate = parseIsoDate(value)
  const [monthCursor, setMonthCursor] = useState<Date>(() => selectedDate ?? new Date())
  const [popoverTop, setPopoverTop] = useState<number | null>(null)
  const verticalOffset = -30

  const updatePopoverPosition = useCallback(() => {
    const container = popoverContainerRef?.current
    const button = buttonRef.current
    if (!container || !button) {
      setPopoverTop(null)
      return
    }
    const containerRect = container.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    setPopoverTop(buttonRect.bottom - containerRect.top + verticalOffset)
  }, [popoverContainerRef, verticalOffset])

  useEffect(() => {
    if (!selectedDate) return
    setMonthCursor(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1))
  }, [selectedDate ? `${selectedDate.getFullYear()}-${selectedDate.getMonth()}` : 'none'])

  useEffect(() => {
    if (!open) return
    const handlePointer = (event: PointerEvent) => {
      if (!popoverRef.current || !buttonRef.current) return
      const target = event.target as Node
      if (!popoverRef.current.contains(target) && !buttonRef.current.contains(target)) {
        setOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', handlePointer)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('pointerdown', handlePointer)
      window.removeEventListener('keydown', handleKey)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !popoverContainerRef?.current) return
    updatePopoverPosition()
    window.addEventListener('resize', updatePopoverPosition)
    window.addEventListener('scroll', updatePopoverPosition, true)
    return () => {
      window.removeEventListener('resize', updatePopoverPosition)
      window.removeEventListener('scroll', updatePopoverPosition, true)
    }
  }, [open, popoverContainerRef, updatePopoverPosition])

  const calendarDays = useMemo(() => buildCalendarDays(monthCursor), [monthCursor])
  const weeks = useMemo(() => {
    const rows: Date[][] = []
    for (let index = 0; index < calendarDays.length; index += 7) {
      rows.push(calendarDays.slice(index, index + 7))
    }
    return rows
  }, [calendarDays])

  const handleSelectDay = (day: Date) => {
    onChange(toInputDate(day))
    setOpen(false)
  }

  const displayValue = formatDateDisplay(value)
  const monthLabel = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
  }).format(monthCursor)
  const containerElement = popoverContainerRef?.current ?? null
  const usePortal = Boolean(containerElement)
  const computedTop = usePortal
    ? popoverTop ??
      (buttonRef.current && containerElement
        ? buttonRef.current.getBoundingClientRect().bottom -
          containerElement.getBoundingClientRect().top +
          verticalOffset
        : 32)
    : null
  const popoverStyle = usePortal
    ? {
        left: '50%',
        transform: 'translateX(-50%)',
        top: computedTop ?? 32,
      }
    : undefined
  const popoverClass = `absolute z-20 w-[162px] rounded-[20px] border border-slate-200/80 bg-white p-2 text-[7.8px] text-slate-600 shadow-[0_12px_24px_rgba(15,23,42,0.12)] ${
    usePortal ? '' : 'left-1/2 top-full mt-2 -translate-x-1/2'
  }`

  const popoverContent = (
    <div ref={popoverRef} className={popoverClass} style={popoverStyle}>
      <div className="flex items-center justify-between text-[7px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        <button
          type="button"
          onClick={() => setMonthCursor((prev) => addMonths(prev, -1))}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          aria-label="Mois précédent"
        >
          <svg viewBox="0 0 16 16" className="h-[9px] w-[9px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6}>
            <path d="m9.5 4-3 4 3 4" />
          </svg>
        </button>
        <span className="text-[8.5px] font-semibold capitalize text-slate-700">{monthLabel}</span>
        <button
          type="button"
          onClick={() => setMonthCursor((prev) => addMonths(prev, 1))}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          aria-label="Mois suivant"
        >
          <svg viewBox="0 0 16 16" className="h-[9px] w-[9px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6}>
            <path d="m6.5 4 3 4-3 4" />
          </svg>
        </button>
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1 text-left text-[6.8px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mt-1 flex flex-col gap-1">
        {weeks.map((week) => (
          <div key={week[0].toISOString()} className="grid grid-cols-7 gap-1">
            {week.map((day) => {
              const isCurrentMonth = day.getMonth() === monthCursor.getMonth()
              const isSelected = isSameDay(day, selectedDate)
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[6.6px] transition focus:outline-none focus:ring-2 focus:ring-indigo-100 ${
                    isSelected
                      ? 'bg-emerald-500 text-white'
                      : isCurrentMonth
                        ? 'bg-slate-100/70 text-slate-700 hover:bg-indigo-50'
                        : 'text-slate-300 hover:bg-indigo-50/70'
                  }`}
                >
                  {day.getDate()}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div className="flex w-full flex-col items-center gap-1">
      <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
        {label}
      </span>
      <div className="relative flex w-full justify-center">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex h-[22px] w-[124px] items-center justify-between rounded-[18px] border border-slate-200/80 bg-white px-2.5 text-[7px] text-slate-600 transition focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
        >
          <span className="truncate text-left">{displayValue}</span>
          <svg
            viewBox="0 0 16 16"
            className="ms-2 h-[10px] w-[10px] text-slate-600"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4.5 2.5v1.5M11.5 2.5v1.5" />
            <rect x="2.25" y="3.5" width="11.5" height="9.75" rx="1.5" />
            <path d="M2.25 6.5h11.5" />
          </svg>
        </button>
        {open
          ? usePortal && containerElement
            ? createPortal(popoverContent, containerElement)
            : popoverContent
          : null}
      </div>
    </div>
  )
}

export function InvoicesWindow({ open, openSignal = 0, onClose }: Props) {
  const [minimized, setMinimized] = useState(false)
  const [restoreKey, setRestoreKey] = useState(0)

  const [sourceMode, setSourceMode] = useState<SourceMode>('sale')
  const [invoice, setInvoice] = useState<InvoiceDraft>(() => createEmptyInvoice())
  const [sales, setSales] = useState<SaleWithLines[]>([])
  const [salesLoading, setSalesLoading] = useState(false)
  const [salesError, setSalesError] = useState<string | null>(null)
  const [saleSearch, setSaleSearch] = useState('')
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null)
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [activeStep, setActiveStep] = useState<StepIndex>(0)
  const [previewZoomOpen, setPreviewZoomOpen] = useState(false)
  const [previewZoomMarkup, setPreviewZoomMarkup] = useState<string | null>(null)

  const invoicePreviewRef = useRef<HTMLDivElement>(null)
  const signatureInputRef = useRef<HTMLInputElement>(null)
  const stampInputRef = useRef<HTMLInputElement>(null)
  const infoSectionRef = useRef<HTMLDivElement>(null)
  const [openCalendars, setOpenCalendars] = useState(0)

  const handleDatePickerOpenChange = useCallback((isOpen: boolean) => {
    setOpenCalendars((prev) => {
      const next = prev + (isOpen ? 1 : -1)
      return next < 0 ? 0 : next
    })
  }, [])

  const productsById = useMemo(() => {
    return products.reduce<Record<string, CatalogProduct>>((acc, product) => {
      acc[product.id] = product
      return acc
    }, {})
  }, [products])

  const productOptions = useMemo<Option[]>(() => {
    return products.map((product) => ({
      value: product.id,
      label: product.name,
    }))
  }, [products])

  const fetchSales = useCallback(async () => {
    setSalesLoading(true)
    setSalesError(null)
    try {
      const { data: salesData, error: salesFetchError } = await supabase
        .from('sales')
        .select('*')
        .order('sale_date', { ascending: false })
        .limit(120)
      if (salesFetchError) throw salesFetchError

      const rows = Array.isArray(salesData) ? salesData : []
      const saleIds = rows.map((sale) => sale.id).filter((id): id is string => Boolean(id))

      let linesBySale: Record<string, SaleLine[]> = {}
      if (saleIds.length) {
        const { data: saleLines, error: linesError } = await supabase
          .from('sale_lines')
          .select('*')
          .in('sale_id', saleIds)
        if (linesError) throw linesError
        if (saleLines) {
          linesBySale = saleLines.reduce<Record<string, SaleLine[]>>((acc, line) => {
            if (!line.sale_id) return acc
            if (!acc[line.sale_id]) acc[line.sale_id] = []
            acc[line.sale_id].push(line as SaleLine)
            return acc
          }, {})
        }
      }

      const contactIds = rows
        .map((sale) => sale.contact_id)
        .filter((contactId): contactId is string => Boolean(contactId))

      let contactsById: Record<string, Contact> = {}
      if (contactIds.length) {
        const { data: contacts, error: contactsError } = await supabase
          .from('contacts')
          .select('*')
          .in('id', contactIds)
        if (contactsError) throw contactsError
        if (contacts) {
          contactsById = contacts.reduce<Record<string, Contact>>((acc, contactRow) => {
            acc[contactRow.id] = contactRow as Contact
            return acc
          }, {})
        }
      }

      const normalized: SaleWithLines[] = rows.map((sale) => {
        const id = String(sale.id)
        const saleLines = (linesBySale[id] || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
        return {
          ...(sale as SaleWithLines),
          id,
          lines: saleLines,
          contact: sale.contact_id ? contactsById[sale.contact_id] : undefined,
        }
      })

      setSales(normalized)
    } catch (error) {
      console.error('Erreur lors du chargement des ventes pour les factures', error)
      setSalesError("Impossible de récupérer les ventes de la caisse pour le moment.")
    } finally {
      setSalesLoading(false)
    }
  }, [])

  const fetchProducts = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, price')
        .order('name', { ascending: true })
      if (error) throw error
      if (Array.isArray(data)) {
        const catalog = data.map((row) => ({
          id: String(row.id),
          name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Produit',
          price: row.price !== null && row.price !== undefined ? Number(row.price) : null,
        }))
        setProducts(catalog)
      }
    } catch (error) {
      console.error('Erreur lors du chargement des produits pour les factures', error)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (minimized) setRestoreKey((key) => key + 1)
    setMinimized(false)
  }, [openSignal, open, minimized])

  useEffect(() => {
    if (!open) return
    setActiveStep(0)
  }, [open])

  useEffect(() => {
    if (!open) return
    setInvoice(createEmptyInvoice())
    setSourceMode('sale')
    setSelectedSaleId(null)
    setSaleSearch('')
    fetchSales()
  }, [open, fetchSales])

  useEffect(() => {
    if (!open) return
    fetchProducts()
  }, [open, fetchProducts])

  const totals = useMemo(() => {
    const subtotal = invoice.lines.reduce((sum, line) => {
      const quantity = Number.isFinite(line.quantity) ? line.quantity : 0
      const price = Number.isFinite(line.unitPrice) ? line.unitPrice : 0
      return sum + quantity * price
    }, 0)
    const taxTotal = invoice.lines.reduce((sum, line) => {
      const quantity = Number.isFinite(line.quantity) ? line.quantity : 0
      const price = Number.isFinite(line.unitPrice) ? line.unitPrice : 0
      const taxRate = Number.isFinite(line.taxRate) ? line.taxRate : 0
      return sum + quantity * price * (taxRate / 100)
    }, 0)
    const grandTotal = subtotal + taxTotal
    return { subtotal, taxTotal, grandTotal }
  }, [invoice.lines])

  const currencyLabel = invoice.currency?.trim() || MAD

  const filteredSales = useMemo(() => {
    if (!saleSearch.trim()) return sales
    const query = saleSearch.trim().toLowerCase()
    return sales.filter((sale) => {
      const values: string[] = []
      if (sale.sale_number) values.push(sale.sale_number)
      if (sale.id) values.push(String(sale.id))
      if (sale.contact?.full_name) values.push(sale.contact.full_name)
      if (sale.contact?.company) values.push(sale.contact.company)
      if (sale.contact?.phone) values.push(sale.contact.phone)
      if (sale.payment_method) values.push(sale.payment_method)
      if (sale.total_amount) values.push(String(sale.total_amount))
      return values.some((value) => value.toLowerCase().includes(query))
    })
  }, [sales, saleSearch])

const previewFrameStyle: CSSProperties = {
  width: `${(A4_WIDTH_PX * INVOICE_PREVIEW_SCALE).toFixed(2)}px`,
  height: `${(A4_HEIGHT_PX * INVOICE_PREVIEW_SCALE).toFixed(2)}px`,
  cursor: PREVIEW_ZOOM_CURSOR,
}

const previewScaleStyle: CSSProperties = {
  transform: `scale(${INVOICE_PREVIEW_SCALE})`,
  transformOrigin: 'top center',
  width: `${A4_WIDTH_MM}mm`,
  cursor: PREVIEW_ZOOM_CURSOR,
}

const invoicePageStyle: CSSProperties = {
  width: `${A4_WIDTH_MM}mm`,
  minHeight: `${A4_HEIGHT_MM}mm`,
  cursor: 'inherit',
}

const previewZoomScaleStyle: CSSProperties = {
  transform: `scale(${PREVIEW_ZOOM_SCALE})`,
  transformOrigin: 'center center',
  width: `${A4_WIDTH_MM}mm`,
  cursor: PREVIEW_ZOOM_CURSOR,
}

const previewZoomContainerStyle: CSSProperties = {
  width: `${(A4_WIDTH_PX * PREVIEW_ZOOM_SCALE).toFixed(2)}px`,
  height: `${(A4_HEIGHT_PX * PREVIEW_ZOOM_SCALE).toFixed(2)}px`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
}

  const handleSelectSale = (saleId: string) => {
    setSelectedSaleId(saleId)
    const sale = sales.find((item) => item.id === saleId)
    if (sale) {
      setInvoice(makeInvoiceFromSale(sale))
      setSourceMode('sale')
      setActiveStep(0)
    }
  }

  const handleSourceSwitch = (mode: SourceMode) => {
    if (mode === sourceMode) return
    setSourceMode(mode)
    if (mode === 'blank') {
      setSelectedSaleId(null)
      setInvoice(createEmptyInvoice())
    } else if (mode === 'sale') {
      setInvoice(createEmptyInvoice())
    }
    setActiveStep(0)
  }

  const handleSelectProduct = useCallback(
    (lineId: string, productId: string) => {
      setInvoice((prev) => ({
        ...prev,
        lines: prev.lines.map((line) => {
          if (line.id !== lineId) return line
          if (line.lockedFromSale) return line
          const product = productsById[productId]
          const nextUnitPrice = product?.price != null ? Number(product.price) : line.unitPrice
          return {
            ...line,
            productId,
            description: product?.name ?? '',
            unitPrice: nextUnitPrice,
          }
        }),
      }))
    },
    [productsById]
  )

  const handleAddLine = () => {
    setInvoice((prev) => ({
      ...prev,
      lines: [...prev.lines, createDefaultLine()],
    }))
  }

  const handleRemoveLine = (lineId: string) => {
    setInvoice((prev) => ({
      ...prev,
      lines: prev.lines.length > 1 ? prev.lines.filter((line) => line.id !== lineId) : prev.lines,
    }))
  }

  const updateLine = (lineId: string, updates: Partial<InvoiceLine>) => {
    setInvoice((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line
        let nextUpdates = updates
        if (line.lockedFromSale) {
          const { quantity, unitPrice, description, productId, ...rest } = updates
          nextUpdates = rest as Partial<InvoiceLine>
        }
        return { ...line, ...nextUpdates }
      }),
    }))
  }

  const updateInvoiceImage = useCallback((field: InvoiceImageField, value: string) => {
    setInvoice((prev) => {
      if (field === 'signatureImage') {
        if (prev.signatureImage === value) return prev
        return { ...prev, signatureImage: value }
      }
      if (prev.stampImage === value) return prev
      return { ...prev, stampImage: value }
    })
  }, [])

  const handleImageChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>, field: InvoiceImageField) => {
      const input = event.target
      const file = input.files?.[0]
      if (!file) {
        input.value = ''
        return
      }
      if (!file.type.startsWith('image/')) {
        input.value = ''
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        updateInvoiceImage(field, typeof reader.result === 'string' ? reader.result : '')
        input.value = ''
      }
      reader.onerror = () => {
        input.value = ''
      }
      reader.readAsDataURL(file)
    },
    [updateInvoiceImage]
  )

  const handleResetImage = useCallback(
    (field: InvoiceImageField) => {
      updateInvoiceImage(field, '')
    },
    [updateInvoiceImage]
  )

  const handlePreviousStep = useCallback(() => {
    setActiveStep((prev) => {
      if (prev <= 0) return prev
      return (prev - 1) as StepIndex
    })
  }, [])

  const handleNextStep = useCallback(() => {
    setActiveStep((prev) => {
      if (prev >= STEP_METADATA.length - 1) return prev
      return (prev + 1) as StepIndex
    })
  }, [])

  const handleOpenPreviewZoom = useCallback(() => {
    const node = invoicePreviewRef.current
    if (!node) return
    setPreviewZoomMarkup(node.outerHTML)
    setPreviewZoomOpen(true)
  }, [])

  const handleClosePreviewZoom = useCallback(() => {
    setPreviewZoomOpen(false)
    setPreviewZoomMarkup(null)
  }, [])

  useEffect(() => {
    if (!previewZoomOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        handleClosePreviewZoom()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previewZoomOpen, handleClosePreviewZoom])

  const handlePrint = () => {
    if (typeof window === 'undefined') return
    const node = invoicePreviewRef.current
    if (!node) return
    const html = node.innerHTML
    const printWindow = window.open('', '_blank', 'width=960,height=720,noopener,noreferrer')
    if (!printWindow) return
    const styles = `
      :root { color-scheme: light; }
      @page { size: A4 portrait; margin: 14mm; }
      *, *::before, *::after {
        box-sizing: border-box;
        font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: inherit;
      }
      body {
        margin: 0;
        padding: 0;
        background: #f8fafc;
        color: #0f172a;
        font-size: 10pt;
        line-height: 1.45;
      }
      .text-\\[\\#ba6a23\\] { color: #ba6a23 !important; }
      .text-\\[\\#be7a2c\\] { color: #be7a2c !important; }
      .text-\\[\\#c36e26\\] { color: #c36e26 !important; }
      .text-\\[\\#c5772c\\] { color: #c5772c !important; }
      .text-\\[\\#b36624\\] { color: #b36624 !important; }
      .text-\\[\\#a3551a\\] { color: #a3551a !important; }
      .text-\\[\\#b26622\\] { color: #b26622 !important; }
      .invoice-print-container {
        width: ${A4_WIDTH_MM}mm;
        min-height: calc(${A4_HEIGHT_MM}mm - 28mm);
        margin: 0 auto;
        background: #ffffff;
        border-radius: 18px;
        padding: 14mm;
        display: flex;
        flex-direction: column;
        gap: 6mm;
      }
      .invoice-print-container .invoice-hero {
        display: flex;
        flex-direction: column;
        gap: 6mm;
        padding: 4mm 0;
        background: transparent;
      }
      .invoice-print-container .invoice-brand-card {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6mm;
      }
      .invoice-print-container .invoice-brand-logo {
        max-height: 16mm;
        width: auto;
      }
      .invoice-print-container .invoice-number-card {
        text-align: right;
        padding: 4mm 0;
        display: flex;
        flex-direction: column;
        gap: 2mm;
        color: #4a3728;
      }
      .invoice-print-container .invoice-number-label {
        text-transform: uppercase;
        letter-spacing: 0.18em;
        font-size: 8pt;
        font-weight: 600;
        color: #c36e26;
      }
      .invoice-print-container .invoice-number {
        font-size: 22pt;
        font-weight: 600;
        color: #0f172a;
        margin: 0;
      }
      .invoice-print-container .invoice-meta-list {
        display: grid;
        gap: 1.6mm;
        font-size: 9.5pt;
      }
      .invoice-print-container .invoice-lines-table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0 3mm;
      }
      .invoice-print-container .invoice-lines-table thead {
        display: table-header-group;
      }
      .invoice-print-container .invoice-lines-table thead th {
        background: rgba(255,249,240,1);
        color: #b26622;
        text-transform: uppercase;
        letter-spacing: 0.14em;
        font-weight: 600;
        font-size: 9.46pt;
        padding: 3mm 4mm;
      }
      .invoice-print-container .invoice-lines-table tbody tr {
        border-radius: 14px;
        border: 1px solid rgba(216,138,58,0.4);
        background: #ffffff;
      }
      .invoice-print-container .invoice-lines-table tbody td {
        font-size: 11pt;
        padding: 3mm 4mm;
        vertical-align: top;
      }
      .invoice-print-container .invoice-lines-table tbody tr,
      .invoice-print-container .invoice-lines-table tbody td {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .invoice-print-container .invoice-summary {
        margin-top: 5mm;
        margin-left: auto;
        width: fit-content;
        text-align: right;
        display: grid;
        gap: 1.6mm;
      }
      .invoice-print-container .invoice-summary p {
        margin: 0;
        font-size: 10pt;
      }
      .invoice-print-container .invoice-summary p:last-child {
        font-size: 11pt;
        font-weight: 600;
      }
      .invoice-print-container .invoice-meta-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(72mm, 1fr));
        gap: 6mm;
      }
      .invoice-print-container .invoice-meta-card {
        background: #fff8ee;
        border-radius: 12px;
        border: 1px solid rgba(216,138,58,0.4);
        padding: 4mm;
      }
      .invoice-print-container .invoice-meta-title {
        display: block;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        font-size: 8.5pt;
        font-weight: 600;
        color: #c5772c;
        margin-bottom: 2.5mm;
      }
      .invoice-print-container .invoice-signature-grid .invoice-meta-title {
        margin-bottom: 0;
      }
      .invoice-print-container .invoice-summary-card {
        margin-top: 6mm;
        margin-left: auto;
        border: 1px solid rgba(255,242,222,1);
        border-radius: 0;
        padding: 4mm 6mm;
        background: #fff8ee;
        color: #475569;
        width: fit-content;
      }
      .invoice-print-container .invoice-summary-card .invoice-summary {
        display: grid;
        gap: 2mm;
      }
      .invoice-print-container .invoice-footer-grid {
        display: grid;
        gap: 4mm;
      }
      .invoice-print-container .invoice-footer-grid p {
        margin: 0;
      }
      .invoice-print-container .invoice-footer-grid p:last-child {
        text-align: right;
      }
      .invoice-print-container .invoice-signature-grid {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0;
        margin-top: auto;
        margin-bottom: 6mm;
      }
      .invoice-print-container .invoice-signature-box {
        border: none;
        border-radius: 12px;
        min-height: 42mm;
        width: 54mm;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        position: relative;
        overflow: hidden;
      }
      .invoice-print-container .invoice-stamp-image,
      .invoice-print-container .invoice-signature-image {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
      .invoice-print-container .invoice-signature-image {
        mix-blend-mode: multiply;
        opacity: 0.9;
      }
      .invoice-print-container .invoice-note-card {
        background: rgba(255,236,214,0.6);
        border: 1px solid rgba(216,138,58,0.3);
        border-radius: 10px;
        padding: 4mm;
        white-space: pre-wrap;
      }
      .invoice-print-container .invoice-divider {
        height: 0.6mm;
        background: rgba(216,138,58,0.35);
        margin-top: 5mm;
      }
      .invoice-print-container .invoice-legal-footer {
        border-top: 1px solid rgba(216,138,58,0.35);
        margin-top: auto;
        padding-top: 4mm;
        font-size: 8.4pt;
        color: #475569;
        text-align: center;
      }
      .invoice-print-container .invoice-legal-footer-line {
        display: flex;
        flex-wrap: wrap;
        gap: 3mm;
        align-items: center;
        justify-content: center;
      }
      .invoice-print-container .invoice-legal-footer-line span {
        white-space: nowrap;
      }
      .invoice-print-container .invoice-legal-footer-line span.separator {
        color: rgba(71,85,105,0.5);
      }
      img {
        max-width: 100%;
        height: auto;
      }
      @media print {
        body { background: #ffffff; }
        .invoice-print-container {
          box-shadow: none;
          border-radius: 0;
          padding: 12mm;
          width: 100%;
          min-height: auto;
        }
      }
    `
    printWindow.document.open()
    printWindow.document.write(`<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charSet="utf-8" />
  <title>Facture ${invoice.invoiceNumber}</title>
  <style>${styles}</style>
</head>
<body>
  <div class="invoice-print-container">${html}</div>
  <script>
    window.focus();
    window.print();
  </script>
</body>
</html>`)
    printWindow.document.close()
  }

  const {
    scrollRef: contentScrollRef,
    trackRef: contentTrackRef,
    scrollMetrics: contentScrollMetrics,
    scrollbarActive: contentScrollbarActive,
    draggingScrollbar: contentDraggingScrollbar,
    hoveringScrollbar: contentHoveringScrollbar,
    handleScroll: handleContentScroll,
    handleTrackPointerEnter: handleContentTrackPointerEnter,
    handleTrackPointerLeave: handleContentTrackPointerLeave,
    handleThumbPointerDown: handleContentThumbPointerDown,
  } = useMacScrollbar({
    dependencies: [
      activeStep,
      invoice.lines.length,
      invoice.notes,
      totals.subtotal,
      totals.taxTotal,
      totals.grandTotal,
    ],
  })

  useEffect(() => {
    const node = contentScrollRef.current
    if (node) {
      node.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [activeStep])

  const previewZoomOverlay =
    previewZoomOpen && previewZoomMarkup && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[160] flex items-center justify-center px-5 py-8 text-slate-900 supports-[backdrop-filter]:bg-slate-900/15 backdrop-blur-[18px] bg-slate-900/30"
            role="dialog"
            aria-modal="true"
            aria-label="Prévisualisation de la facture agrandie"
            onClick={handleClosePreviewZoom}
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                handleClosePreviewZoom()
              }}
              className="absolute right-8 top-8 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-slate-500 shadow-lg backdrop-blur-sm transition hover:bg-white hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-white/80"
              aria-label="Fermer l’aperçu agrandi"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.7}>
                <path d="M5 5l10 10M15 5 5 15" />
              </svg>
            </button>
            <div style={previewZoomContainerStyle}>
              <div
                className="pointer-events-none"
                style={previewZoomScaleStyle}
                dangerouslySetInnerHTML={{ __html: previewZoomMarkup }}
              />
            </div>
          </div>,
          document.body
        )
      : null

  const currentStep = STEP_METADATA[activeStep]
  const canGoPrevious = activeStep > 0
  const canGoNext = activeStep < STEP_METADATA.length - 1

  if (!open || minimized) return null

  return (
    <>
      <MacWindow
      title="Factures"
      width={960}
      dockId="invoices"
      restoreSignal={restoreKey}
      centerVertically
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
      allowOverflow
    >
      <div className="flex h-full gap-4 px-4 pt-4 pb-2 text-slate-800">
        <aside className="w-[240px] shrink-0">
          <div className="flex h/full flex-col gap-4 pb-2 pl-[22px]">
            <section className="w-[200px]">
              <div className="mt-2 inline-flex items-center rounded-2xl bg-black/5 p-0.5">
                <button
                  type="button"
                  onClick={() => handleSourceSwitch('sale')}
                  className={`h-7 px-3 text-[10.2px] rounded-2xl transition-colors ${
                    sourceMode === 'sale'
                      ? 'bg-white/70 text-slate-900 shadow'
                      : 'text-slate-700 hover:bg-black/10'
                  }`}
                >
                  Ventes caisse
                </button>
                <button
                  type="button"
                  onClick={() => handleSourceSwitch('blank')}
                  className={`h-7 px-3 text-[10.2px] rounded-2xl transition-colors ${
                    sourceMode === 'blank'
                      ? 'bg-white/70 text-slate-900 shadow'
                      : 'text-slate-700 hover:bg-black/10'
                  }`}
                >
                  Facture vierge
                </button>
              </div>
            </section>

            <section className="flex w-[200px] flex-col gap-2">
              <div className="mt-1.5">
                <label className="sr-only" htmlFor="invoice-sale-search">
                  Rechercher une vente
                </label>
                <div className="relative w-full">
                  <input
                    id="invoice-sale-search"
                    type="search"
                    value={saleSearch}
                    onChange={(event) => setSaleSearch(event.target.value)}
                    placeholder="Numéro, client, montant..."
                    className="h-7 w-full rounded-2xl border border-slate-200/80 bg-white/95 pl-7 pr-2.5 text-[10.26375px] text-slate-600 placeholder:text-slate-400 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    disabled={salesLoading || sourceMode === 'blank'}
                  />
                  <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
                    <svg
                      viewBox="0 0 20 20"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="9" cy="9" r="4" />
                      <path d="m15 15-2.5-2.5" />
                    </svg>
                  </span>
                </div>
              </div>
              <div className="mt-2 h-[327px] overflow-y-auto pr-0.5">
                {salesLoading ? (
                  <p className="text-left text-[10.26375px] text-slate-500">Chargement…</p>
                ) : salesError ? (
                  <p className="text-[10.26375px] text-rose-500">{salesError}</p>
                ) : filteredSales.length === 0 ? (
                  <p className="text-[10.26375px] text-slate-500">
                    {sales.length === 0
                      ? 'Aucune vente enregistrée pour le moment.'
                      : 'Aucun résultat pour cette recherche.'}
                  </p>
                ) : (
                  <ul className="flex w-full flex-col gap-2.5">
                    {filteredSales.map((sale) => {
                      const isActive = sale.id === selectedSaleId && sourceMode === 'sale'
                      const saleDateLabel = sale.sale_date
                        ? formatDateForDisplay(formatIsoInput(sale.sale_date))
                        : 'Date inconnue'
                      const totalLabel = Number.isFinite(sale.total_amount)
                        ? `${formatFr(Number(sale.total_amount) || 0, 2)} ${MAD}`
                        : '—'
                      return (
                        <li key={sale.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectSale(sale.id)}
                            className={`w-full rounded-2xl border px-2.5 py-1.5 text-left transition ${
                              isActive
                                ? 'border-indigo-300 bg-indigo-50/70 text-indigo-900 shadow-sm'
                                : 'border-slate-200/80 bg-white/80 text-slate-700 hover:border-slate-300 hover:bg-white'
                            }`}
                          >
                            <p className="text-[7.6978125px] font-semibold uppercase tracking-[0.119em] text-slate-500">
                              {sale.sale_number?.trim() || sale.id.slice(0, 8).toUpperCase()}
                            </p>
                            <p className="mt-0.5 text-[9.088550625px] font-medium">
                              {sale.contact?.full_name || sale.contact?.company || 'Client caisse'}
                            </p>
                            <p className="mt-0.5 flex items-center justify-between text-[9.237375px] text-slate-500">
                              <span className="text-emerald-500">{saleDateLabel}</span>
                              <span>{totalLabel}</span>
                            </p>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </section>

          </div>
        </aside>
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="relative mx-auto flex-1 w-full max-w-[660px] overflow-hidden px-2 pt-2 pb-2">
            <button
              type="button"
              onClick={handlePreviousStep}
              disabled={!canGoPrevious}
              className="group absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-rose-200/70 bg-white/95 p-3 text-rose-500 shadow-[0_18px_34px_rgba(15,23,42,0.12)] transition hover:border-rose-300 hover:text-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-200 disabled:cursor-not-allowed disabled:opacity-40 lg:left-2"
              aria-label="Étape précédente"
            >
              <ArrowIcon direction="left" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleNextStep}
              disabled={!canGoNext}
              className="group absolute right-6 top-1/2 -translate-y-1/2 rounded-full border border-rose-200/70 bg-white/95 p-3 text-rose-500 shadow-[0_18px_34px_rgba(15,23,42,0.12)] transition hover:border-rose-300 hover:text-rose-600 focus:outline-none focus:ring-2 focus:ring-rose-200 disabled:cursor-not-allowed disabled:opacity-40 lg:right-6"
              aria-label="Étape suivante"
            >
              <ArrowIcon direction="right" className="h-4 w-4" />
            </button>
            <div
              ref={contentScrollRef}
              className="slim-scrollbar h-full overflow-y-auto pr-4"
              onScroll={handleContentScroll}
            >
              <div className="flex min-h-full flex-col gap-4 pb-2">
                <footer className="rounded-[26px] border border-slate-200/70 bg-white/85 px-3.5 py-2 sm:py-0 sm:pl-3.5 sm:pr-1">
                  <div className="flex flex-col gap-3 sm:h-7 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-[8px] text-slate-600 sm:flex sm:h-full sm:flex-1 sm:items-center">
                      <span className="font-medium text-slate-500">Total TTC estimé</span>
                      <span className="ml-2 text-[11.05px] font-semibold text-slate-900">
                        {formatFr(totals.grandTotal, 2)} {currencyLabel}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-wrap items-center justify-end gap-3 sm:flex-nowrap sm:gap-4">
                      {activeStep === 1 ? (
                        <button
                          type="button"
                          onClick={handleAddLine}
                          className="inline-flex h-[20px] items-center gap-1.5 rounded-full bg-[#0f4f92]/70 px-2.5 text-[7.9030875px] font-semibold text-white shadow-lg transition-colors hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:outline-none focus:ring-2 focus:ring-[#0f4f92]/25 sm:ml-auto sm:mr-0"
                        >
                          <span className="text-base leading-none">＋</span>
                          Ajouter un produit
                        </button>
                      ) : null}
                      {activeStep === STEP_METADATA.length - 1 ? (
                        <button
                          type="button"
                          onClick={handlePrint}
                          className="inline-flex h-[20px] items-center gap-1.5 rounded-full bg-[#0f4f92]/70 px-2.5 text-[7.9030875px] font-semibold text-white shadow-lg transition-colors hover:bg-[#0f4f92]/75 active:bg-[#0d467f]/65 focus:outline-none focus:ring-2 focus:ring-[#0f4f92]/25"
                        >
                          <svg
                            viewBox="0 0 20 20"
                            className="h-3 w-3"
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.6}
                            aria-hidden="true"
                          >
                            <path d="M6 7V3h8v4" />
                            <rect x="4" y="7" width="12" height="8" rx="1.5" />
                            <path d="M6 11h8v6H6z" />
                          </svg>
                          Imprimer / PDF
                        </button>
                      ) : null}
                    </div>
                  </div>
                </footer>

                {activeStep === 0 ? (
                  <div className="mx-auto grid w-full max-w-[680px] gap-5 lg:grid-cols-2 lg:gap-x-4">
                    <section
                      ref={infoSectionRef}
                      className="relative rounded-[30px] border border-slate-200/70 bg-white/90 p-4 shadow-[0_18px_40px_rgba(15,23,42,0.08)] lg:w-[80%] lg:justify-self-end"
                    >
                      <div className="mb-3 flex flex-col items-center gap-1 text-left">
                      <h3 className={SECTION_TITLE_CLASS}>Informations facture</h3>
                      <p className="text-[10.26375px] text-slate-500"></p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-4 text-[8.62155px]">
                      <label className="col-span-2 flex w-full flex-col items-center gap-1">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Numéro
                        </span>
                        <input
                          value={invoice.invoiceNumber}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, invoiceNumber: event.target.value }))
                          }
                          className="h-6 w-full rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-600 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <DatePickerField
                        label="Émission"
                        value={invoice.issueDate}
                        onChange={(nextValue) => setInvoice((prev) => ({ ...prev, issueDate: nextValue }))}
                        popoverContainerRef={infoSectionRef}
                      />
                      <DatePickerField
                        label="Échéance"
                        value={invoice.dueDate}
                        onChange={(nextValue) => setInvoice((prev) => ({ ...prev, dueDate: nextValue }))}
                        popoverContainerRef={infoSectionRef}
                      />
                      <label className="col-span-2 flex w-full flex-col items-center gap-1">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Conditions de paiement
                        </span>
                        <input
                          value={invoice.paymentTerms}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, paymentTerms: event.target.value }))
                          }
                          placeholder="Paiement à réception, 30 jours fin de mois, etc."
                          className="h-6 w-full rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-600 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <div className="col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200/70 bg-white/75 p-3">
                          <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                            Signature
                          </span>
                          <div className="relative aspect-square w-full max-w-[108px]">
                            <button
                              type="button"
                              onClick={() => signatureInputRef.current?.click()}
                              className="group absolute inset-0 flex items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-white/60 p-3 transition hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            >
                              {invoice.signatureImage ? (
                                <img
                                  src={invoice.signatureImage}
                                  alt="Signature téléversée"
                                  className="block h-full w-full object-contain"
                                />
                              ) : (
                                <>
                                  <UploadIcon className="h-6 w-6 text-slate-300 transition-colors group-hover:text-slate-400" />
                                  <span className="sr-only">Importer une signature</span>
                                </>
                              )}
                            </button>
                            {invoice.signatureImage && (
                              <button
                                type="button"
                                onClick={() => handleResetImage('signatureImage')}
                                className="absolute right-1.5 top-1.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-rose-100/70 bg-rose-50/80 text-rose-300 shadow-sm transition hover:border-rose-400 hover:bg-rose-500 hover:text-white focus:outline-none focus:ring-2 focus:ring-rose-200 z-10"
                              >
                                <span className="sr-only">Retirer la signature importée</span>
                                <CloseIcon className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                          <input
                            ref={signatureInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/jpg"
                            className="sr-only"
                            onChange={(event) => handleImageChange(event, 'signatureImage')}
                          />
                        </div>
                        <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200/70 bg-white/75 p-3">
                          <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                            Cachet
                          </span>
                          <div className="relative aspect-square w-full max-w-[108px]">
                            <button
                              type="button"
                              onClick={() => stampInputRef.current?.click()}
                              className="group absolute inset-0 flex items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-white/60 p-3 transition hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            >
                              {invoice.stampImage ? (
                                <img
                                  src={invoice.stampImage}
                                  alt="Cachet téléversé"
                                  className="block h-full w-full object-contain"
                                />
                              ) : (
                                <>
                                  <UploadIcon className="h-6 w-6 text-slate-300 transition-colors group-hover:text-slate-400" />
                                  <span className="sr-only">Importer un cachet</span>
                                </>
                              )}
                            </button>
                            {invoice.stampImage && (
                              <button
                                type="button"
                                onClick={() => handleResetImage('stampImage')}
                                className="absolute right-1.5 top-1.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-rose-100/70 bg-rose-50/80 text-rose-300 shadow-sm transition hover:border-rose-400 hover:bg-rose-500 hover:text-white focus:outline-none focus:ring-2 focus:ring-rose-200 z-10"
                              >
                                <span className="sr-only">Retirer le cachet importé</span>
                                <CloseIcon className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                          <input
                            ref={stampInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/jpg"
                            className="sr-only"
                            onChange={(event) => handleImageChange(event, 'stampImage')}
                          />
                        </div>
                      </div>
                    </div>
                  </section>

                    <section className="rounded-[30px] border border-slate-200/70 bg-white/90 p-4 shadow-[0_18px_40px_rgba(15,23,42,0.08)] lg:w-[80%] lg:justify-self-start">
                      <div className="mb-3 flex flex-col items-center gap-1 text-left">
                      <h3 className={SECTION_TITLE_CLASS}>Client</h3>
                      <p className="text-[10.26375px] text-slate-500"></p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-4 text-[8.62155px]">
                      <label className="col-span-2 flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Nom / Raison sociale
                        </span>
                        <input
                          value={invoice.clientName}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientName: event.target.value }))
                          }
                          className="h-6 rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <label className="col-span-2 flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Société (optionnel)
                        </span>
                        <input
                          value={invoice.clientCompany || ''}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientCompany: event.target.value }))
                          }
                          className="h-6 rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <label className="col-span-2 flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Adresse
                        </span>
                        <textarea
                          value={invoice.clientAddress}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientAddress: event.target.value }))
                          }
                          rows={2}
                          className="h-6 resize-none rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <label className="flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Téléphone
                        </span>
                        <input
                          value={invoice.clientPhone}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientPhone: event.target.value }))
                          }
                          className="h-6 rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <label className="flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          Email
                        </span>
                        <input
                          value={invoice.clientEmail}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientEmail: event.target.value }))
                          }
                          className="h-6 rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <label className="col-span-2 flex flex-col gap-1 pl-1.5">
                        <span className="text-left text-[7.9030875px] font-semibold uppercase tracking-[0.102em] text-slate-500">
                          ICE
                        </span>
                        <input
                          value={invoice.clientIce}
                          onChange={(event) =>
                            setInvoice((prev) => ({ ...prev, clientIce: event.target.value }))
                          }
                          className="h-6 rounded-2xl border border-slate-200/80 bg-white px-3 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                    </div>
                    </section>
                  </div>
                ) : null}

                {activeStep === 1 ? (
                  <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-between gap-4">
                    <section className="mx-auto flex w-full max-w-[480px] flex-1 flex-col rounded-3xl border border-slate-200/70 bg-white/85 px-4 pb-4 pt-2 shadow-[0_16px_34px_rgba(15,23,42,0.06)]">
                      <div className="flex-1 overflow-x-auto min-h-0">
                      <table className="min-w-full border-separate border-spacing-y-2 text-[10.26375px] text-slate-600">
                        <thead>
                          <tr className="text-center text-[6.7px] uppercase tracking-[0.136em] text-slate-500">
                            <th className="rounded-l-2xl bg-slate-100/70 px-3 py-1.5 text-center">Produit</th>
                            <th className="w-[48px] bg-slate-100/70 px-2 py-1.5 text-center">Qté</th>
                            <th className="w-[44px] bg-slate-100/70 px-1.5 py-1.5 text-center">PU HT</th>
                            <th className="w-[48px] bg-slate-100/70 px-2 py-1.5 text-center">TVA %</th>
                            <th className="w-[120px] rounded-r-2xl bg-slate-100/70 px-2.5 py-1.5 text-center">Total HT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {invoice.lines.map((line) => {
                            const lineOptions =
                              line.productId && !productsById[line.productId]
                                ? [
                                    {
                                      value: line.productId,
                                      label: line.description || 'Produit',
                                    },
                                    ...productOptions,
                                  ]
                                : productOptions
                            const lineSubtotal =
                              (Number.isFinite(line.quantity) ? line.quantity : 0) *
                              (Number.isFinite(line.unitPrice) ? line.unitPrice : 0)
                            const isDiscountLine = line.productId == null && line.description && line.unitPrice < 0
                            return (
                              <tr key={line.id} className="rounded-2xl bg-white/80 shadow-sm text-center">
                                <td className="rounded-l-2xl px-3 py-1.5 align-middle">
                                  {isDiscountLine || line.lockedFromSale ? (
                                    <div className="min-h-[24px] rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-1.5 text-center text-[7.9030875px] text-slate-600">
                                      <span className="block truncate font-medium text-slate-800">
                                        {line.description || 'Article'}
                                      </span>
                                      {line.productId && line.lockedFromSale && (
                                        <span className="text-[7px] uppercase tracking-[0.16em] text-slate-400">Ligne importée</span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex justify-center">
                                      <Select
                                        value={line.productId ?? ''}
                                        onChange={(value) => handleSelectProduct(line.id, value)}
                                        options={lineOptions}
                                        placeholder="Sélectionner un produit"
                                        className="!h-6 !w-full !max-w-[200px] !rounded-xl !pl-2.5 !pr-6 !text-center text-[7.9030875px]"
                                        disabled={productOptions.length === 0}
                                      />
                                    </div>
                                  )}
                                </td>
                                <td className="w-[48px] px-2 py-1.5 align-middle">
                                  {line.lockedFromSale ? (
                                    <div className="flex h-6 items-center justify-center rounded-xl border border-transparent bg-white/60 px-1.5 text-center text-[7.9030875px] font-semibold text-slate-700">
                                      {formatFr(line.quantity, Number.isInteger(line.quantity) ? 0 : 3)}
                                    </div>
                                  ) : (
                                    <NumberInput
                                      value={line.quantity}
                                      onChange={(value) => updateLine(line.id, { quantity: value })}
                                      decimals={0}
                                      min={0}
                                      className="h-6 w-[46px] rounded-xl border border-slate-200/80 bg-white px-1.5 text-center text-[7.9030875px] text-slate-600 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                    />
                                  )}
                                </td>
                                <td className="w-[44px] px-1.5 py-1.5 align-middle">
                                  <div className="flex h-6 items-center justify-center rounded-xl border border-transparent bg-white/60 px-1 text-center text-[7.9030875px] font-semibold text-slate-700">
                                    {formatFr(line.unitPrice, 2)}
                                  </div>
                                </td>
                                <td className="w-[48px] px-2 py-1.5 align-middle">
                                  <NumberInput
                                    value={line.taxRate}
                                    onChange={(value) => updateLine(line.id, { taxRate: value })}
                                    decimals={2}
                                    min={0}
                                    className="h-6 w-[42px] rounded-xl border border-slate-200/80 bg-white px-1 text-center text-[7.9030875px] text-slate-600 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                  />
                                </td>
                                <td className="rounded-r-2xl px-2.5 py-1.5 align-middle">
                                  <div className="flex items-center justify-center gap-2">
                                    <span className="text-[7.9030875px] font-semibold text-slate-800">
                                      {formatFr(lineSubtotal, 2)} {currencyLabel}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveLine(line.id)}
                                      disabled={invoice.lines.length <= 1 || line.lockedFromSale}
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-rose-200/70 bg-white text-rose-500 transition hover:border-rose-300 hover:text-rose-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-300"
                                      aria-label="Supprimer la ligne"
                                    >
                                      <svg
                                        viewBox="0 0 20 20"
                                        className="h-3 w-3"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={1.6}
                                        aria-hidden="true"
                                      >
                                        <path d="M5 5l10 10M15 5l-10 10" />
                                      </svg>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                      </div>
                    </section>

                    <section className="mx-auto w-full max-w-[480px] rounded-3xl border border-slate-200/70 bg-white/85 p-4 shadow-[0_16px_34px_rgba(15,23,42,0.05)]">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                        <h3 className={SECTION_TITLE_CLASS}>Notes</h3>
                        <textarea
                          value={invoice.notes}
                          onChange={(event) => setInvoice((prev) => ({ ...prev, notes: event.target.value }))}
                          rows={3}
                          placeholder="Ajoutez vos conditions générales, mentions légales ou un message personnalisé."
                          className="w-full flex-1 rounded-2xl border border-slate-200/80 bg-white px-3 py-1.5 text-[8.62155px] text-slate-700 focus:border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </div>
                    </section>
                  </div>
                ) : null}

                {activeStep === 2 ? (
                  <section className="mx-auto w-full">
                    <div className="flex justify-center">
                      <div
                        className="relative mt-3 flex justify-center overflow-visible"
                        style={previewFrameStyle}
                      >
                        <div
                          className="origin-top focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200"
                          style={{ ...previewScaleStyle, cursor: PREVIEW_ZOOM_CURSOR }}
                          role="button"
                          tabIndex={0}
                          aria-label="Agrandir la prévisualisation de la facture"
                          onClick={handleOpenPreviewZoom}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              handleOpenPreviewZoom()
                            }
                          }}
                        >
                          <div
                            ref={invoicePreviewRef}
                            className="invoice-page mx-auto flex w-full flex-col rounded-[26px] border border-slate-200/75 bg-white px-12 py-10 text-slate-900"
                            style={invoicePageStyle}
                          >
                    <header className="invoice-hero flex flex-col gap-6 px-2 py-4 md:flex-row md:items-center md:justify-between">
                      <div className="invoice-brand-card flex flex-col gap-5 md:flex-row md:items-center">
                        <img
                          src="/Logo/Logo%20Sabaya.png"
                          alt="Sabaya by Charifa Beauty"
                          className="invoice-brand-logo h-24 w-auto object-contain"
                        />
                      </div>
                      <div className="invoice-number-card px-6 py-4 text-left text-[8.62155px] text-slate-600">
                        <p className="invoice-number-label text-[8.1px] font-semibold uppercase tracking-[0.18em] text-[#c36e26]">
                          Facture
                        </p>
                        <p className="invoice-number mt-1 text-3xl font-semibold text-slate-900">
                          {invoice.invoiceNumber || '—'}
                        </p>
                        <div className="invoice-meta-list mt-3 space-y-1.5">
                          <p>
                            <span className="font-medium text-slate-500">Émise le&nbsp;:</span>{' '}
                            {formatDateForDisplay(invoice.issueDate)}
                          </p>
                          <p>
                            <span className="font-medium text-slate-500">Échéance&nbsp;:</span>{' '}
                            {formatDateForDisplay(invoice.dueDate)}
                          </p>
                          <p>
                            <span className="font-medium text-slate-500">Conditions&nbsp;:</span>{' '}
                            {invoice.paymentTerms || '—'}
                          </p>
                          {invoice.sourceSaleNumber && (
                            <p>
                              <span className="font-medium text-slate-500">Vente caisse&nbsp;:</span>{' '}
                              {invoice.sourceSaleNumber}
                              {invoice.saleDate ? ` · ${formatDateForDisplay(invoice.saleDate)}` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    </header>

                    <div className="invoice-meta-grid mt-6 grid gap-6 md:grid-cols-2">
                      <div className="invoice-meta-card px-5 py-4 text-left text-[8.62155px] text-slate-600">
                        <p className="invoice-meta-title text-[7.9030875px] font-semibold uppercase tracking-[0.136em] text-[#c5772c]">
                          Émetteur
                        </p>
                        <p className="mt-2 text-left text-[11.9px] font-semibold text-slate-900">
                          {COMPANY_INFO.name}
                        </p>
                        <div className="mt-1.5 grid gap-1 text-[8.62155px] text-slate-600">
                          <p>
                            <span className="font-medium text-slate-500">Titulaire bancaire&nbsp;:</span> {COMPANY_INFO.accountHolder}
                          </p>
                          <p>
                            <span className="font-medium text-slate-500">Compte&nbsp;:</span> {COMPANY_INFO.accountNumber}
                          </p>
                        </div>
                      </div>
                      <div className="invoice-meta-card px-5 py-4 text-right text-[8.62155px] text-slate-600">
                        <p className="invoice-meta-title text-[7.9030875px] font-semibold uppercase tracking-[0.136em] text-[#c5772c] text-right">
                          Destinataire
                        </p>
                        <p className="mt-2 text-[11.9px] font-semibold text-slate-900">
                          {invoice.clientName || 'Client'}
                        </p>
                        {invoice.clientCompany && (
                          <p className="text-right text-[11.05px] text-slate-600">{invoice.clientCompany}</p>
                        )}
                        {invoice.clientAddress && (
                          <p className="whitespace-pre-wrap text-right text-[8.62155px] leading-relaxed text-slate-600">
                            {invoice.clientAddress}
                          </p>
                        )}
                        {invoice.clientPhone && (
                          <p className="text-right text-[8.62155px] text-slate-600">
                            <span className="font-medium text-slate-500">Tel&nbsp;:</span> {invoice.clientPhone}
                          </p>
                        )}
                        {invoice.clientEmail && (
                          <p className="text-right text-[8.62155px] text-slate-600">
                            <span className="font-medium text-slate-500">Email&nbsp;:</span> {invoice.clientEmail}
                          </p>
                        )}
                        {invoice.clientIce && (
                          <p className="text-right text-[8.62155px] text-slate-600">
                            <span className="font-medium text-slate-500">ICE&nbsp;:</span> {invoice.clientIce}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-6 overflow-x-auto">
                      <table className="invoice-lines-table min-w-full border-separate border-spacing-y-2 text-[9.48px]">
                        <thead>
                          <tr className="text-center text-[6.72px] uppercase tracking-[0.18em] text-[#b26622]">
                            <th className="bg-[#fff9f0] px-4 py-1.5 text-center text-[6.72px] font-semibold">
                              Produit
                            </th>
                            <th className="bg-[#fff9f0] px-3 py-1.5 text-center text-[6.72px] font-semibold">Qté</th>
                            <th className="bg-[#fff9f0] px-3 py-1.5 text-center text-[6.72px] font-semibold">PU HT</th>
                            <th className="bg-[#fff9f0] px-3 py-1.5 text-center text-[6.72px] font-semibold">TVA %</th>
                            <th className="bg-[#fff9f0] px-3 py-1.5 text-center text-[6.72px] font-semibold">Total HT</th>
                            <th className="bg-[#fff9f0] px-3 py-1.5 text-center text-[6.72px] font-semibold">
                              Total TTC
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {invoice.lines.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-4 text-left text-[9.48px] text-slate-500">
                                Ajoutez des lignes pour construire la facture.
                              </td>
                            </tr>
                          ) : (
                            invoice.lines.map((line) => {
                              const quantity = Number.isFinite(line.quantity) ? line.quantity : 0
                              const unitPrice = Number.isFinite(line.unitPrice) ? line.unitPrice : 0
                              const taxRate = Number.isFinite(line.taxRate) ? line.taxRate : 0
                              const lineSubtotal = quantity * unitPrice
                              const lineTax = lineSubtotal * (taxRate / 100)
                              const lineTotal = lineSubtotal + lineTax
                              return (
                                <tr
                                  key={line.id}
                                  className="rounded-2xl border border-amber-200 bg-white text-slate-700"
                                >
                                  <td className="rounded-l-2xl px-4 py-3 align-middle text-center">
                                    <p className="font-semibold text-slate-800">
                                      {line.description?.trim() || 'Article'}
                                    </p>
                                  </td>
                                  <td className="px-3 py-3 text-center">
                                    {formatFr(quantity, Number.isInteger(quantity) ? 0 : 3)}
                                  </td>
                                  <td className="px-3 py-3 text-center">{formatFr(unitPrice, 2)}</td>
                                  <td className="px-3 py-3 text-center">{formatFr(taxRate, 2)}</td>
                                  <td className="px-3 py-3 text-center font-medium">
                                    {formatFr(lineSubtotal, 2)} {currencyLabel}
                                  </td>
                                  <td className="rounded-r-2xl px-3 py-3 text-center font-semibold text-slate-900">
                                    {formatFr(lineTotal, 2)} {currencyLabel}
                                  </td>
                                </tr>
                              )
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="invoice-summary-card mt-6 self-end border border-[#fff2de] bg-[#fff8ee] px-6 py-4 text-center text-[8.62155px] text-slate-600">
                      <p className="invoice-meta-title text-center text-[7.9030875px] font-semibold uppercase tracking-[0.136em] text-[#c5772c]">Récapitulatif</p>
                      <div className="mt-2 space-y-1 text-center text-[8.62155px] text-slate-700">
                        <p>
                          <span className="font-medium text-[#b36624]">Total HT :</span> {formatFr(totals.subtotal, 2)} {currencyLabel}
                        </p>
                        <p>
                          <span className="font-medium text-[#b36624]">TVA :</span> {formatFr(totals.taxTotal, 2)} {currencyLabel}
                        </p>
                        <p className="text-[9.95px] font-semibold text-slate-900">
                          Total TTC : {formatFr(totals.grandTotal, 2)} {currencyLabel}
                        </p>
                      </div>
                    </div>

                    {invoice.notes.trim() && (
                      <div className="invoice-note-card mt-6 rounded-2xl border border-slate-200/70 bg-slate-50/70 px-4 py-3 text-[8.62155px] text-slate-700">
                        <p className="invoice-meta-title text-[7.9030875px] font-semibold uppercase tracking-[0.136em] text-slate-500">
                          Notes
                        </p>
                        <p className="mt-2 whitespace-pre-wrap leading-relaxed">{invoice.notes}</p>
                      </div>
                    )}

                    <div className="invoice-signature-grid mt-auto flex flex-col items-center gap-0 pb-4">
                      <p className="invoice-meta-title mb-0 text-[7.9030875px] font-semibold uppercase tracking-[0.136em] text-slate-500">
                        Cachet &amp; Signature
                      </p>
                      <div className="flex flex-col items-center gap-0">
                        <div className="invoice-signature-box relative flex aspect-square w-36 items-center justify-center">
                          {invoice.stampImage ? (
                            <img
                              src={invoice.stampImage}
                              alt="Cachet téléversé"
                              className="invoice-stamp-image absolute inset-0 h-full w-full object-contain"
                            />
                          ) : (
                            !invoice.signatureImage && (
                              <>
                                <UploadIcon className="h-7 w-7 text-slate-300" />
                                <span className="sr-only">Cachet à importer</span>
                              </>
                            )
                          )}
                          {invoice.signatureImage ? (
                            <img
                              src={invoice.signatureImage}
                              alt="Signature téléversée"
                              className="invoice-signature-image absolute inset-0 h-full w-full object-contain"
                            />
                          ) : (
                            invoice.stampImage && <span className="sr-only">Signature à importer</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="invoice-legal-footer mt-4 border-t border-amber-200/60 pt-4 text-center text-[7.95px] text-slate-600">
                      <div className="invoice-legal-footer-line flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                        <span className="font-semibold text-slate-700 uppercase tracking-[0.24em]">Charifa Beauty</span>
                        <span className="separator">|</span>
                        <span>{COMPANY_INFO.address}</span>
                        <span className="separator">|</span>
                        <span>{COMPANY_INFO.city} · {COMPANY_INFO.country}</span>
                        <span className="separator">|</span>
                        <span>Tel : {COMPANY_INFO.phone}</span>
                        <span className="separator">|</span>
                        <span>Email : {COMPANY_INFO.email}</span>
                        <span className="separator">|</span>
                        <span>IF : {COMPANY_INFO.taxId}</span>
                        <span className="separator">|</span>
                        <span>ICE : {COMPANY_INFO.ice}</span>
                        <span className="separator">|</span>
                        <span>RC : {COMPANY_INFO.rcNumber}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}
              </div>
            </div>

            {contentScrollMetrics.canScroll ? (
              <div
                ref={contentTrackRef}
                className="absolute inset-y-3 right-0 flex w-6 justify-end"
                onPointerEnter={handleContentTrackPointerEnter}
                onPointerLeave={handleContentTrackPointerLeave}
              >
                <div
                  className={`pointer-events-auto w-1.5 rounded-full bg-slate-900/35 transition-opacity duration-150 ${
                    contentDraggingScrollbar ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                  style={{
                    height: `${contentScrollMetrics.thumbHeight}px`,
                    transform: `translateY(${contentScrollMetrics.thumbTop}px)`,
                    opacity:
                      contentScrollMetrics.canScroll &&
                      (contentScrollbarActive || contentHoveringScrollbar || contentDraggingScrollbar)
                        ? 1
                        : 0,
                  }}
                  onPointerDown={handleContentThumbPointerDown}
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>
      </MacWindow>
      {previewZoomOverlay}
    </>
  )
}
