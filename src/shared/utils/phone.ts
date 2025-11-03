const DEFAULT_COUNTRY_CODE = '212'

function stripNonDigits(value: string): string {
  return value.replace(/\D+/g, '')
}

function normalizeDigits(value: string): string {
  let digits = stripNonDigits(value.trim())
  if (digits.startsWith('00')) {
    digits = digits.slice(2)
  }
  return digits
}

function splitPhoneDigits(raw: string, defaultCountryCode: string) {
  const digits = normalizeDigits(raw)
  if (!digits) {
    return { countryCode: defaultCountryCode, nationalNumber: '' }
  }

  // Handle domestic format with leading zero.
  if (digits.length === 10 && digits.startsWith('0')) {
    return {
      countryCode: defaultCountryCode,
      nationalNumber: digits.slice(1),
    }
  }

  let nationalNumber = digits
  let countryCode = defaultCountryCode

  if (digits.length > 9) {
    nationalNumber = digits.slice(-9)
    let prefix = digits.slice(0, digits.length - nationalNumber.length)

    // Detect extra domestic zero bundled with the country code.
    if (prefix.length > 3 && prefix.endsWith('0')) {
      const trimmed = prefix.replace(/0+$/, '')
      if (trimmed.length >= 1 && trimmed.length <= 3) {
        prefix = trimmed
      }
    }

    if (prefix) {
      countryCode = prefix
    }
  } else if (digits.length < 9 && digits.startsWith('0')) {
    nationalNumber = digits.replace(/^0+/, '') || '0'
  }

  // Ensure national number never exceeds 9 digits.
  if (nationalNumber.length > 9) {
    nationalNumber = nationalNumber.slice(-9)
  }

  return { countryCode, nationalNumber }
}

function formatNationalNumber(nationalNumber: string): string {
  if (!nationalNumber) return ''
  const first = nationalNumber[0] ?? ''
  const remainder = nationalNumber.slice(1)
  const pairs: string[] = []

  for (let i = 0; i < remainder.length; i += 2) {
    pairs.push(remainder.slice(i, i + 2))
  }

  const groups = [first, ...pairs].filter(Boolean)
  return groups.join(' ')
}

export function formatPhoneNumber(
  value: string | null | undefined,
  options?: { defaultCountryCode?: string }
): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''

  const defaultCountryCode = options?.defaultCountryCode ?? DEFAULT_COUNTRY_CODE
  const { countryCode, nationalNumber } = splitPhoneDigits(raw, defaultCountryCode)
  const formattedNational = formatNationalNumber(nationalNumber)

  if (!formattedNational) {
    return `+(${countryCode || defaultCountryCode})`
  }

  return `+(${countryCode || defaultCountryCode}) ${formattedNational}`
}

export function normalizePhoneDigits(value: string | null | undefined): string {
  if (!value) return ''
  return normalizeDigits(value)
}
