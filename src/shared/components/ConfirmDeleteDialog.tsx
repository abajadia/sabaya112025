import { createPortal } from 'react-dom'

type ConfirmDeleteDialogProps = {
  open: boolean
  title: string
  message: string
  badgeLabel?: string
  cancelLabel?: string
  confirmLabel?: string
  onCancel: () => void
  onConfirm?: () => void
  loading?: boolean
  tone?: 'danger' | 'info'
}

export function ConfirmDeleteDialog({
  open,
  title,
  message,
  badgeLabel,
  cancelLabel = 'Annuler',
  confirmLabel = 'Supprimer',
  onCancel,
  onConfirm,
  loading = false,
  tone = 'danger',
}: ConfirmDeleteDialogProps) {
  if (!open) return null
  if (typeof document === 'undefined') return null

  const toneStyles =
    tone === 'info'
      ? { icon: 'info', iconWrapper: 'bg-sky-100 text-sky-500' }
      : { icon: 'warning', iconWrapper: 'bg-rose-100 text-rose-500' }

  const cancelText = cancelLabel
  const confirmText = loading ? 'Suppression…' : confirmLabel
  const showConfirm = typeof onConfirm === 'function'

  return createPortal(
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
      onClick={() => {
        if (loading) return
        onCancel()
      }}
      role="presentation"
    >
      <div
        className="w-[320px] max-w-[90%] rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-2xl backdrop-blur"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
      >
        <div className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full shadow-inner ${toneStyles.iconWrapper}`}>
          <span className="msr msr-thin text-[22px]">{toneStyles.icon}</span>
        </div>
        <h3 id="confirm-delete-title" className="text-center text-[15px] font-semibold text-slate-900">
          {title}
        </h3>
        <p className="mt-2 text-center text-[11px] leading-5 text-slate-600">{message}</p>
        {badgeLabel ? (
          <div className="mt-3 text-center text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
              <span className="msr msr-thin text-[12px]">layers</span>
              {badgeLabel}
            </span>
          </div>
        ) : null}
        <div className="mt-5 flex items-center justify-center gap-3">
          {cancelText ? (
            <button
              type="button"
              onClick={onCancel}
              className="h-8 rounded-full border border-slate-300 bg-white px-4 text-[12px] font-medium text-slate-600 shadow-sm transition hover:border-slate-400 hover:text-slate-700 disabled:opacity-60 disabled:pointer-events-none"
              disabled={loading}
            >
              {cancelText}
            </button>
          ) : null}
          {showConfirm ? (
            <button
              type="button"
              onClick={onConfirm}
              className={`h-8 rounded-full px-4 text-[12px] font-medium text-white shadow-sm transition ${
                tone === 'info' ? 'bg-blue-500 hover:bg-blue-600' : 'bg-rose-500 hover:bg-rose-600'
              } disabled:opacity-60 disabled:pointer-events-none`}
              disabled={loading}
            >
              {confirmText}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  )
}
