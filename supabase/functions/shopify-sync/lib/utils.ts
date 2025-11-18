export function cleanString(value: unknown) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function toNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return 0
  const num = Number.parseFloat(String(value))
  return Number.isFinite(num) ? num : 0
}

export function sanitizeDate(value?: string | null) {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.valueOf())) return null
  return parsed.toISOString()
}

export function subtractMinutes(value: string, minutes: number) {
  const parsed = new Date(value)
  const shifted = new Date(parsed.getTime() - minutes * 60_000)
  return shifted.toISOString()
}
