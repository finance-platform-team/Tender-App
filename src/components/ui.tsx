import type { ReactNode } from 'react'
import { Download, X } from 'lucide-react'
import { useEscape } from './hooks'
import { ImageCanvas, PdfPages } from './PdfPages'
import type { StoredFile } from '../data/files'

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

/* ---------- In-app file viewer (PDF / image) ---------- */

export function FileViewer({ name, file, error, onDownload, onClose }: {
  name: string; file?: StoredFile; error?: string; onDownload: () => void; onClose: () => void
}) {
  useEscape(true, onClose)
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="file-viewer" role="dialog" aria-modal="true" aria-label={name} onClick={(e) => e.stopPropagation()}>
        <div className="file-viewer-head">
          <span className="file-viewer-name" title={name}>{name}</span>
          <button className="btn" onClick={onDownload} disabled={!file}><Download /> Download</button>
          <button className="close-btn" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        <div className="file-viewer-body">
          {error ? <div className="pdf-msg pdf-error">{error}</div>
            : !file ? <div className="pdf-msg"><span className="spinner" /> Downloading file… Large files can take a while.</div>
            : file.preview === 'image' ? <ImageCanvas blob={file.blob} name={file.name} /> : <PdfPages bytes={file.bytes} />}
        </div>
      </div>
    </div>
  )
}
