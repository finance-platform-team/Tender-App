export type TenderStatus = 'Draft' | 'Submitted' | 'Under evaluation' | 'Awarded' | 'Lost' | 'Cancelled'
export type Region = 'Egypt' | 'KSA'
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'none'

export interface Tender {
  id: string
  reference: string
  title: string
  client: string
  category: string
  region: Region
  status: TenderStatus
  deadline: string // yyyy-mm-dd
  value: number | null
  owner: string
  notes: string
}

export const STATUSES: TenderStatus[] = ['Draft', 'Submitted', 'Under evaluation', 'Awarded', 'Lost', 'Cancelled']
export const CATEGORIES = ['Construction', 'Medical equipment', 'Medical supplies', 'IT & software', 'Services', 'Other']
export const REGIONS: Region[] = ['Egypt', 'KSA']

const OPEN: TenderStatus[] = ['Draft', 'Submitted', 'Under evaluation']
export const isOpen = (t: Tender) => OPEN.includes(t.status)

export function todayISO(): string {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function daysUntil(iso: string): number {
  const ms = new Date(iso + 'T00:00:00').getTime() - new Date(todayISO() + 'T00:00:00').getTime()
  return Math.round(ms / 86400000)
}

/** A draft whose submission deadline has passed. */
export const isOverdue = (t: Tender) => t.status === 'Draft' && !!t.deadline && daysUntil(t.deadline) < 0
export const isDueSoon = (t: Tender) => isOpen(t) && !!t.deadline && daysUntil(t.deadline) >= 0 && daysUntil(t.deadline) <= 7

export function statusTone(t: Tender): Tone {
  if (isOverdue(t)) return 'bad'
  switch (t.status) {
    case 'Awarded': return 'ok'
    case 'Under evaluation': return 'warn'
    case 'Submitted': return 'info'
    case 'Lost': return 'bad'
    default: return 'none'
  }
}

export const statusLabel = (t: Tender) => (isOverdue(t) ? 'Overdue' : t.status)

export function nextReference(existing: Tender[]): string {
  const year = new Date().getFullYear()
  const prefix = `TND-${year}-`
  const max = existing
    .filter((t) => t.reference.startsWith(prefix))
    .reduce((m, t) => Math.max(m, Number(t.reference.slice(prefix.length)) || 0), 0)
  return prefix + String(max + 1).padStart(3, '0')
}

const money = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
export const formatMoney = (v: number | null) => (v == null ? '—' : money.format(v))
export function formatCompact(v: number): string {
  if (v >= 1e9) return (v / 1e9).toFixed(1) + 'B'
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M'
  if (v >= 1e3) return (v / 1e3).toFixed(0) + 'K'
  return String(v)
}
export function formatDate(iso: string): string {
  if (!iso) return '—'
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}
