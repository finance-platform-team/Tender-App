import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useEscape } from './hooks'

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'accent' | 'none'

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`status tint-${tone}`}>{children}</span>
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

interface DrawerProps {
  open: boolean
  title: string
  icon: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Wider panel for dense content (evaluation). */
  wide?: boolean
}

export function Drawer({ open, title, icon, onClose, children, footer, wide }: DrawerProps) {
  useEscape(open, onClose)
  return (
    <>
      <div className={`scrim${open ? ' open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside className={`drawer${wide ? ' wide' : ''}${open ? ' open' : ''}`} role="dialog" aria-modal="true" aria-label={title} aria-hidden={!open}>
        <div className="drawer-head">
          <span className="head-icon">{icon}</span>
          <h2 className="drawer-title">{title}</h2>
          <button className="close-btn" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </>
  )
}
