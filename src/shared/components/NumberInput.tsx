import { useEffect, useState } from 'react'
import { formatFr, parseFr } from '@/shared/utils/number'

type Props = {
  value?: number
  onChange: (n: number) => void
  className?: string
  decimals?: number
  min?: number
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
}

export function NumberInput({
  value = 0,
  onChange,
  className,
  decimals = 2,
  min,
  placeholder = '0',
  disabled = false,
  readOnly = false,
}: Props) {
  const [text, setText] = useState<string>('')
  const [editing, setEditing] = useState(false)

  // keep text in sync when not editing
  useEffect(() => {
    if (!editing) setText(formatFr(value, decimals))
  }, [value, decimals, editing])

  function onFocus() {
    if (disabled || readOnly) return
    setEditing(true)
    // clear initial zero while editing
    if (!value) {
      setText('')
    } else {
      // show compact value without thousands separators while editing
      const compact = formatFr(value, decimals).replace(/\s|\u202F/g, '')
      setText(compact)
    }
  }

  function onBlur() {
    if (disabled || readOnly) return
    let n = parseFr(text, decimals)
    if (typeof min === 'number') n = Math.max(min, n)
    onChange(n)
    setEditing(false)
    setText(formatFr(n, decimals))
  }

  function onInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (disabled || readOnly) return
    let raw = e.target.value
    // unify decimal separator and keep digits + one comma
    raw = raw.replace(/\./g, ',')
    // remove invalid chars
    raw = raw.replace(/[^0-9,]/g, '')
    // ensure a single comma
    const parts = raw.split(',')
    if (parts.length > 2) raw = parts[0] + ',' + parts.slice(1).join('')
    // remove leading zeros like 000123 => 123 (but keep 0,xx)
    if (raw.startsWith('0') && raw.length > 1 && raw[1] !== ',') {
      raw = raw.replace(/^0+(?=\d)/, '')
    }
    setText(raw)
    const n = parseFr(raw, decimals)
    onChange(n)
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={onInputChange}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      readOnly={readOnly}
      aria-readonly={readOnly || undefined}
    />
  )
}
