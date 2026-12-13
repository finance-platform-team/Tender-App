import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'

/** Calls handler when Escape is pressed while active. */
export function useEscape(active: boolean, handler: () => void) {
  const ref = useRef(handler)
  useEffect(() => { ref.current = handler })
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') ref.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

/** Popover open state that closes on outside click and Escape. */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEscape(open, () => setOpen(false))
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])
  return { open, setOpen, ref }
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
}

/** Replacement for window.confirm: `const ok = await confirm({...})`. */
export function useConfirm() {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...opts, resolve })), [])
  const close = (v: boolean) => { state?.resolve(v); setState(null) }
  const confirmBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (state) confirmBtn.current?.focus() }, [state])
  useEscape(!!state, () => close(false))

  const modal = state && (
    <div className="modal-scrim" onClick={() => close(false)}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 className="modal-title" id="confirm-title">{state.title}</h2>
        <p className="modal-msg">{state.message}</p>
        <div className="modal-actions">
          <button className="btn" onClick={() => close(false)}>Cancel</button>
          <button ref={confirmBtn} className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>
            {state.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
  return { confirm, modal }
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; key: number } | null>(null)
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), 3200)
    return () => clearTimeout(t)
  }, [msg])
  const toast = useCallback((text: string) => setMsg({ text, key: Date.now() }), [])
  const node = msg && (
    <div className="toast" role="status" key={msg.key}><CheckCircle2 />{msg.text}</div>
  )
  return { toast, node }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
