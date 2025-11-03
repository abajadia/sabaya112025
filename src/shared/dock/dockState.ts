export function getDockButton(id: string): HTMLElement | null {
  return document.querySelector(`[data-dock-id="${id}"]`) as HTMLElement | null
}

export function setDockOpen(id: string, open: boolean): void {
  const btn = getDockButton(id)
  if (!btn) return
  btn.classList.toggle('is-open', open)
}

export function setDockMinimized(id: string, minimized: boolean): void {
  const btn = getDockButton(id)
  if (!btn) return
  btn.classList.toggle('is-minimized', minimized)
}

export function bounceDockIcon(id: string): void {
  const btn = getDockButton(id)
  if (!btn) return
  btn.classList.add('dock-bounce')
  btn.addEventListener('animationend', () => btn.classList.remove('dock-bounce'), { once: true })
}

