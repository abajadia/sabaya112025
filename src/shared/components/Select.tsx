import { createPortal } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export type Option = { value: string; label: string }

type Props = {
  value?: string
  onChange: (v: string) => void
  options: Array<string | Option>
  placeholder?: string
  className?: string
  disabled?: boolean
}

export function Select({ value, onChange, options, placeholder, className, disabled = false }: Props) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ left: number; top: number; width: number } | null>(null)
  const [focusIndex, setFocusIndex] = useState<number>(-1)

  const opts = useMemo<Option[]>(() => options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)), [options])
  const current = opts.find(o => o.value === value)

  const updateCoords = useCallback(() => {
    const rect = btnRef.current?.getBoundingClientRect()
    if (!rect) return
    setCoords({ left: rect.left, top: rect.bottom + 8, width: rect.width })
  }, [])

  const toggle = useCallback(() => {
    if (disabled) return
    updateCoords()
    setOpen((o) => !o)
  }, [disabled, updateCoords])

  const close = useCallback(() => {
    setOpen(false)
    setFocusIndex(-1)
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (btnRef.current?.contains(target)) return
      if (panelRef.current?.contains(target)) return
      close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close()
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setFocusIndex((index) => Math.min(opts.length - 1, index + 1))
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setFocusIndex((index) => Math.max(0, index === -1 ? 0 : index - 1))
        return
      }
      if (event.key === 'Enter' && focusIndex >= 0) {
        onChange(opts[focusIndex].value)
        close()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', updateCoords)
    window.addEventListener('scroll', updateCoords, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', updateCoords)
      window.removeEventListener('scroll', updateCoords, true)
    }
  }, [open, focusIndex, opts, onChange, close, updateCoords])

  useEffect(() => {
    if (!open) return
    updateCoords()
  }, [open, updateCoords])

  useEffect(() => {
    if (disabled) close()
  }, [disabled, close])

  const renderOption = useCallback(
    (option: Option, index: number) => {
      const selected = option.value === value
      const active = index === focusIndex
      return (
        <li key={option.value}>
          <button
            type="button"
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] transition-colors ${
              selected ? 'bg-slate-100 text-slate-900' : active ? 'bg-slate-50 text-slate-900' : 'text-slate-700 hover:bg-slate-50'
            }`}
            onMouseEnter={() => setFocusIndex(index)}
            onMouseLeave={() => setFocusIndex(-1)}
            onClick={() => {
              onChange(option.value)
              close()
            }}
          >
            <span className="truncate">{option.label}</span>
            {selected && (
              <svg
                viewBox="0 0 20 20"
                className="ml-auto h-3.5 w-3.5 text-slate-500"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 10l3 3 7-7" />
              </svg>
            )}
          </button>
        </li>
      )
    },
    [close, focusIndex, onChange, value]
  )

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        className={`relative flex h-8 w-full items-center justify-start rounded-full border border-slate-200 bg-white/90 pl-3 pr-8 text-left text-[11px] outline-none transition
        focus:border-slate-300 focus:ring-2 focus:ring-slate-300/80 ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${className ?? ''}`}
      >
        <span className={`block w-full truncate ${current ? 'text-slate-800' : 'text-slate-400'}`}>
          {current ? current.label : placeholder ?? 'Sélectionner'}
        </span>
        <span className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 8l4 4 4-4" />
          </svg>
        </span>
      </button>
      {open && coords &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[1050]"
            style={{ left: coords.left, top: coords.top, width: coords.width }}
          >
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur-sm">
              <ul className="max-h-56 overflow-auto py-1">
                {opts.length ? opts.map((option, index) => renderOption(option, index)) : (
                  <li className="px-3 py-2 text-center text-[12px] text-slate-500">Aucune option</li>
                )}
              </ul>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
