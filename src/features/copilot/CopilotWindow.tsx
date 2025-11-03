import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MacWindow } from '@/shared/components/window/MacWindow'
import { supabase } from '@/shared/supabase/client'
import { renderMarkdown } from '@/shared/utils/markdown'
import { useSettings } from '@/shared/state/settings'

type ChatRole = 'user' | 'assistant' | 'system'

type ChatMessage = {
  id: string
  role: ChatRole
  content: string
  createdAt: number
}

type CopilotWindowProps = {
  open: boolean
  openSignal?: number
  initialQuestion?: string | null
  onClose: () => void
}

function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const MAX_MEMORY_MESSAGES = 50
const MEMORY_WARNING_THRESHOLD = 5

export function CopilotWindow({
  open,
  openSignal = 0,
  initialQuestion,
  onClose,
}: CopilotWindowProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputValue, setInputValue] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [memoryWarning, setMemoryWarning] = useState<string | null>(null)
  const [typingMessageId, setTypingMessageId] = useState<string | null>(null)
  const [typingVisible, setTypingVisible] = useState('')
  const [minimized, setMinimized] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const lastSignalRef = useRef<number>(0)
  const { avatarUrl } = useSettings()

  const conversation = useMemo(() => messages, [messages])

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    window.requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    })
  }, [])

  const focusInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }, [])

  useEffect(() => {
    if (!open) return
    setMinimized(false)
    const timer = window.setTimeout(() => {
      focusInput()
      scrollToBottom()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [open, focusInput, scrollToBottom])

  useEffect(() => {
    if (open) setMinimized(false)
  }, [openSignal, open])

  useEffect(() => {
    if (!open) return
    scrollToBottom()
  }, [conversation, loading, open, scrollToBottom])

useEffect(() => {
  if (!typingMessageId) {
    setTypingVisible('')
    return
  }
  const target = messages.find((msg) => msg.id === typingMessageId)
  if (!target) {
    setTypingMessageId(null)
    setTypingVisible('')
    return
  }

  let index = 0
  const text = target.content
  const step = Math.max(1, Math.round(text.length / 60))
  let frame = 0

  const tick = () => {
    index = Math.min(text.length, index + step)
    setTypingVisible(text.slice(0, index))
    if (index < text.length) {
      frame = window.requestAnimationFrame(tick)
    } else {
      setTypingMessageId(null)
      setTypingVisible('')
    }
  }

  frame = window.requestAnimationFrame(tick)
  return () => window.cancelAnimationFrame(frame)
}, [typingMessageId, messages])

  useEffect(() => {
    const count = conversation.length
    if (count >= MAX_MEMORY_MESSAGES) {
      setMemoryWarning('Mémoire saturée : seules les 50 derniers messages sont conservés. Les plus anciens sont déjà archivés.')
    } else if (count >= MAX_MEMORY_MESSAGES - MEMORY_WARNING_THRESHOLD) {
      const remaining = MAX_MEMORY_MESSAGES - count
      const plural = remaining > 1 ? 's' : ''
      setMemoryWarning(`Mémoire presque pleine (${count}/${MAX_MEMORY_MESSAGES}). Encore ${remaining} message${plural} avant que les plus anciens soient remplacés.`)
    } else {
      setMemoryWarning(null)
    }
  }, [conversation])

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((prev) => {
      const next = [...prev, message]
      if (next.length > MAX_MEMORY_MESSAGES) {
        return next.slice(next.length - MAX_MEMORY_MESSAGES)
      }
      return next
    })
  }, [])

  const handleAssistantError = useCallback((fallback: string) => {
    const systemMessage: ChatMessage = {
      id: makeId(),
      role: 'system',
      content: fallback,
      createdAt: Date.now(),
    }
    appendMessage(systemMessage)
  }, [appendMessage])

  const sendQuestion = useCallback(
    async (question: string) => {
      const trimmed = question.trim()
      if (!trimmed) return

      const userMessage: ChatMessage = {
        id: makeId(),
        role: 'user',
        content: trimmed,
        createdAt: Date.now(),
      }
      appendMessage(userMessage)
      setLoading(true)
      setErrorBanner(null)
      setTypingMessageId(null)

      const historyPayload = [...conversation, userMessage]
        .filter((msg) => msg.role === 'user' || msg.role === 'assistant')
        .slice(-MAX_MEMORY_MESSAGES)
        .map((msg) => ({ role: msg.role, content: msg.content }))

      try {
        const { data, error } = await supabase.functions.invoke('ai-assistant', {
          body: { question: trimmed, history: historyPayload },
        })

        if (error) {
          console.error('Sabaya Copilot invocation failed', error)
          setErrorBanner('Impossible de contacter Sabaya Copilot pour le moment.')
          handleAssistantError('Je n’ai pas pu contacter Sabaya Copilot. Réessayons dans un instant.')
          return
        }

        const answer = (data as { answer?: string } | null)?.answer ?? 'Je n’ai pas trouvé de réponse.'
        const messageId = makeId()
        const assistantMessage: ChatMessage = {
          id: messageId,
          role: 'assistant',
          content: answer,
          createdAt: Date.now(),
        }
        appendMessage(assistantMessage)
        setTypingMessageId(messageId)
        setTypingVisible('')
      } catch (err) {
        console.error('Sabaya Copilot unexpected error', err)
        setErrorBanner('Une erreur inattendue est survenue.')
        handleAssistantError('Une erreur inattendue est survenue. Merci de réessayer dans un instant.')
        setTypingMessageId(null)
        setTypingVisible('')
      } finally {
        setLoading(false)
      }
    },
    [appendMessage, conversation, handleAssistantError]
  )

  useEffect(() => {
    if (!open) return
    if (openSignal === lastSignalRef.current) return
    lastSignalRef.current = openSignal

    const trimmed = (initialQuestion ?? '').trim()
    if (trimmed) {
      setMessages([])
      setInputValue('')
      void sendQuestion(trimmed)
    } else {
      setMessages((prev) => prev)
      setInputValue('')
    }
  }, [initialQuestion, open, openSignal, sendQuestion])

  const handleSubmit = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      if (loading) return
      const trimmed = inputValue.trim()
      if (!trimmed) return
      setInputValue('')
      void sendQuestion(trimmed)
    },
    [inputValue, loading, sendQuestion]
  )

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        handleSubmit()
      }
    },
    [handleSubmit]
  )

  if (!open || minimized) return null

  return (
    <MacWindow
      title="Sabaya Copilot"
      dockId="copilot"
      onClose={onClose}
      onMinimize={() => setMinimized(true)}
      allowOverflow
      centered
      glassVariant="searchGlass"
    >
      <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[28px] px-6 pb-6 pt-6 text-slate-100">
        {errorBanner && (
          <div className="mb-3 rounded-lg border border-amber-300/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {errorBanner}
          </div>
        )}

        {memoryWarning && (
          <div className="mb-3 rounded-lg border border-slate-500/60 bg-slate-800/60 px-3 py-2 text-xs text-slate-200">
            {memoryWarning}
          </div>
        )}

        <div className="relative flex-1 overflow-hidden rounded-[28px] bg-transparent text-slate-900">
          <div ref={scrollRef} className="h-full overflow-y-auto px-5 py-6">
            <div className="space-y-3.5">
              {conversation.map((message) => {
                const isUser = message.role === 'user'
                const isAssistant = message.role === 'assistant'
                const isSystem = message.role === 'system'
                const contentHtml = (isAssistant || isSystem) && message.id !== typingMessageId ? renderMarkdown(message.content) : null
                const isTyping = typingMessageId === message.id
                const assistantIcon = (
                  <div className="-mt-0.5 grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-white/90 via-slate-100 to-slate-300 shadow-[0_6px_14px_-8px_rgba(15,23,42,0.65)]">
                    <div className="relative grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-white via-white to-slate-200 shadow-[0_2px_6px_rgba(15,23,42,0.15)]">
                      <svg viewBox="0 0 24 24" className="h-5 w-5 text-slate-500" aria-hidden="true">
                        <rect x="4.4" y="7.3" width="15.2" height="11" rx="4" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.2"/>
                        <circle cx="9.4" cy="12.8" r="1.1" fill="currentColor" fillOpacity="0.6" />
                        <circle cx="14.8" cy="12.8" r="1.1" fill="currentColor" fillOpacity="0.6" />
                        <path d="M9.2 15.7c1.1 1.3 3.2 1.3 4.3 0" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeOpacity="0.65" fill="none" />
                        <path d="M8 6.4l0.4-1.3a1.5 1.5 0 011.4-1h4.4a1.5 1.5 0 011.4 1l0.4 1.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.5" fill="none" />
                        <circle cx="7" cy="9.9" r="0.55" fill="currentColor" fillOpacity="0.55" />
                        <circle cx="17" cy="9.9" r="0.55" fill="currentColor" fillOpacity="0.55" />
                      </svg>
                    </div>
                  </div>
                )
                const userIcon = (
                  <div className="mt-[3px] h-8 w-8 overflow-hidden rounded-full border border-slate-500 shadow-sm">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center bg-slate-700 text-slate-300 text-[16px]">
                        <span className="msr msr-thin text-[18px]">person</span>
                      </div>
                    )}
                  </div>
                )
                return (
                  <div key={message.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : ''}`}>
                      {isUser ? userIcon : assistantIcon}
                      <div
                        className={`max-w-[24rem] text-[10.5px] leading-[1.34] ${
                          isUser
                            ? 'rounded-3xl border border-white/20 bg-white/35 px-3 py-1.5 text-slate-600 shadow-sm backdrop-blur'
                            : isSystem
                            ? 'rounded-3xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-slate-600 shadow-sm backdrop-blur font-mono'
                            : 'rounded-3xl border border-white/18 bg-white/30 px-3 py-1.5 text-slate-600 shadow-sm backdrop-blur'
                        }`}
                      >
                        {isAssistant ? (
                          isTyping ? (
                            <div className="whitespace-pre-wrap leading-[1.35] text-slate-600">
                              <span>{typingVisible || ''}</span>
                              <span className="ml-[2px] inline-block h-4 w-[2px] animate-pulse bg-slate-500 align-baseline"></span>
                            </div>
                          ) : (
                            <div
                              className="whitespace-pre-wrap leading-[1.34] text-slate-600 [&_strong]:font-semibold [&_strong]:text-slate-700 [&_p]:m-0 [&_p]:leading-[1.34] [&_ul]:m-0 [&_ul]:pl-4 [&_ul]:list-disc [&_ul>li]:m-0 [&_ul>li]:leading-[1.34] [&_ol]:m-0 [&_ol]:pl-4 [&_ol]:list-decimal [&_ol>li]:m-0 [&_ol>li]:leading-[1.34] [&_li>p]:m-0 [&_li>p]:leading-[1.34]"
                              dangerouslySetInnerHTML={{ __html: contentHtml ?? '' }}
                            />
                          )
                        ) : isSystem ? (
                          <div
                            className="whitespace-pre-wrap leading-[1.35] font-mono text-slate-600 [&_strong]:font-semibold [&_strong]:text-slate-700 [&_p]:m-0 [&_p]:leading-[1.35] [&_ul]:m-0 [&_ul]:pl-4 [&_ul]:list-disc [&_ul>li]:m-0 [&_ul>li]:leading-[1.35] [&_ol]:m-0 [&_ol]:pl-4 [&_ol]:list-decimal [&_ol>li]:m-0 [&_ol>li]:leading-[1.35] [&_li>p]:m-0 [&_li>p]:leading-[1.35]"
                            dangerouslySetInnerHTML={{ __html: contentHtml ?? '' }}
                          />
                        ) : (
                          <span className="block whitespace-pre-wrap leading-[1.35] text-slate-600">{message.content}</span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}

              {loading && (
                <div className="flex justify-start">
                  <div className="flex items-center gap-2.5 rounded-3xl bg-white/12 px-3.5 py-2.5 text-[13px] text-slate-900 backdrop-blur">
                    <span className="h-2.5 w-2.5 animate-ping rounded-full bg-slate-500/70"></span>
                    Rédaction de la réponse…
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 text-slate-900">
          <div className="flex items-center gap-3 rounded-[18px] px-4 py-3 backdrop-blur-lg bg-black/25">
            <textarea
              ref={inputRef}
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={loading ? 'Réponse en cours…' : 'Écrivez votre message…'}
              className="max-h-36 min-h-[48px] flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-white/90 placeholder:text-white/55 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !inputValue.trim()}
              className="inline-flex h-9 items-center justify-center rounded-full bg-white/85 px-4 text-[12px] font-semibold text-slate-900 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Envoyer
            </button>
          </div>
        </form>
      </div>
    </MacWindow>
  )
}
