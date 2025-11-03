import { FormEvent, useCallback, useState } from 'react'

type SearchBarProps = {
  onSubmitQuestion: (question: string) => void
  onOpenWindow: () => void
}

export function SearchBar({ onSubmitQuestion, onOpenWindow }: SearchBarProps) {
  const [question, setQuestion] = useState('')

  const handleSubmit = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      const trimmed = question.trim()
      if (!trimmed) {
        onOpenWindow()
        return
      }

      onSubmitQuestion(trimmed)
      setQuestion('')
    },
    [onOpenWindow, onSubmitQuestion, question]
  )

  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-6 w-[min(620px,92vw)] space-y-2">
      <form
        onSubmit={handleSubmit}
        className="rounded-full border border-white/20 bg-white/10 backdrop-blur-lg shadow-[0_20px_60px_-28px_rgba(15,23,42,0.95)] p-1"
      >
        <div className="flex items-center gap-2 px-3 py-1">
          <button
            type="button"
            onClick={onOpenWindow}
            className="hidden h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white/80 transition hover:bg-white/25 focus:bg-white/25 focus:outline-none sm:flex"
            aria-label="Ouvrir Sabaya Copilot"
          >
            ✦
          </button>
          <input
            placeholder="Posez une question à Sabaya Copilot"
            className="flex-1 bg-transparent h-11 text-[15px] outline-none text-white placeholder:text-white/65"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center justify-center rounded-full bg-white/85 px-4 text-sm font-semibold text-slate-900 transition hover:bg-white"
            aria-label="Envoyer la question au copilote"
          >
            Envoyer
          </button>
        </div>
      </form>
      <p className="text-center text-[11px] font-medium uppercase tracking-[0.22em] text-white/55">
        Appuyez sur Entrée pour ouvrir Sabaya Copilot
      </p>
    </div>
  )
}
