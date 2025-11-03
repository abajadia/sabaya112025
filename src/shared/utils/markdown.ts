import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({
  breaks: true,
  gfm: true,
})

export function renderMarkdown(markdown: string): string {
  const normalised = (markdown ?? '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/\n$/g, '')
    .trim()
  const parsed = marked.parse(normalised)
  const html =
    typeof window === 'undefined'
      ? (parsed as string)
      : DOMPurify.sanitize(parsed as string, { USE_PROFILES: { html: true } })

  return html.replace(/[\s\u00a0]+$/g, '')
}
