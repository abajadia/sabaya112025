export function formatFr(n: number, decimals: number = 2): string {
  if (!Number.isFinite(n)) n = 0
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n)
}

export function parseFr(input: string, decimals: number = 2): number {
  if (!input) return 0
  const cleaned = input
    .replace(/\s|\u202F/g, '') // remove spaces and narrow no‑break spaces
    .replace(',', '.')
    .replace(/[^0-9.\-]/g, '')
  const n = parseFloat(cleaned)
  if (!Number.isFinite(n)) return 0
  const factor = Math.pow(10, decimals)
  return Math.round(n * factor) / factor
}

export function coerceNumeric(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isFinite(asNumber) ? asNumber : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
