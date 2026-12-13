import { useState } from 'react'
import { FilePlus2, FileText, Loader2, Pencil, Trash2 } from 'lucide-react'
import {
  CATEGORIES, REGIONS, STATUSES, formatDate, formatMoney, statusLabel, statusTone,
  type Region, type Tender, type TenderStatus,
} from '../tenders'
import { Drawer, StatusPill } from './ui'

export type DrawerState =
  | { mode: 'closed' }
  | { mode: 'new' }
  | { mode: 'view'; tender: Tender }
  | { mode: 'edit'; tender: Tender }

interface Props {
  state: DrawerState
  onClose: () => void
  onEdit: (t: Tender) => void
  onSave: (data: Omit<Tender, 'id' | 'reference'>, existing?: Tender) => Promise<void>
  onDelete: (t: Tender) => void
}

type Form = { title: string; client: string; category: string; region: Region; status: TenderStatus; deadline: string; value: string; owner: string; notes: string }
const EMPTY: Form = { title: '', client: '', category: CATEGORIES[0], region: 'Egypt', status: 'Draft', deadline: '', value: '', owner: '', notes: '' }

function toForm(t?: Tender): Form {
  if (!t) return EMPTY
  return { ...t, value: t.value == null ? '' : String(t.value) }
}

export function TenderDrawer({ state, onClose, onEdit, onSave, onDelete }: Props) {
  const editing = state.mode === 'new' || state.mode === 'edit'
  const [form, setForm] = useState<Form>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  // Keep the last content while the drawer slides closed.
  const [shown, setShown] = useState<DrawerState>(state)

  // Reset the form whenever a new drawer state arrives (adjusting state during render).
  if (state.mode !== 'closed' && state !== shown) {
    setShown(state)
    if (state.mode === 'new' || state.mode === 'edit') {
      setForm(toForm(state.mode === 'edit' ? state.tender : undefined))
      setErrors({}); setFormError('')
    }
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }))
  }

  const validate = () => {
    const e: typeof errors = {}
    if (!form.title.trim()) e.title = 'Title is required.'
    if (!form.client.trim()) e.client = 'Client is required.'
    if (!form.deadline) e.deadline = 'Submission deadline is required.'
    if (form.value && (isNaN(Number(form.value)) || Number(form.value) < 0)) e.value = 'Enter a positive number.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const submit = async () => {
    if (!validate()) return
    setSaving(true); setFormError('')
    try {
      await onSave({
        title: form.title.trim(), client: form.client.trim(), category: form.category, region: form.region,
        status: form.status, deadline: form.deadline, value: form.value ? Number(form.value) : null,
        owner: form.owner.trim(), notes: form.notes.trim(),
      }, state.mode === 'edit' ? state.tender : undefined)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the tender.')
    } finally {
      setSaving(false)
    }
  }

  const s = state.mode === 'closed' ? shown : state
  const title = s.mode === 'new' ? 'New tender' : s.mode === 'edit' ? 'Edit tender' : 'Tender details'
  const icon = s.mode === 'new' ? <FilePlus2 /> : s.mode === 'edit' ? <Pencil /> : <FileText />
  const viewT = s.mode === 'view' ? s.tender : undefined

  const footer = editing ? (
    <>
      <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button className="btn btn-primary" onClick={submit} disabled={saving}>
        {saving && <Loader2 className="spin" />}{s.mode === 'new' ? 'Create tender' : 'Save changes'}
      </button>
    </>
  ) : viewT ? (
    <>
      <button className="btn btn-ghost" onClick={() => onDelete(viewT)} style={{ color: 'var(--bad)' }}><Trash2 />Delete</button>
      <span className="spacer" />
      <button className="btn btn-primary" onClick={() => onEdit(viewT)}><Pencil />Edit</button>
    </>
  ) : undefined

  const field = (k: keyof Form, label: string, input: React.ReactNode, required = false, hint?: string) => (
    <div className="field">
      <label className="field-label" htmlFor={`f-${k}`}>{label}{required && <span className="req">*</span>}</label>
      {input}
      {errors[k] ? <span className="field-error">{errors[k]}</span> : hint && <span className="field-hint">{hint}</span>}
    </div>
  )
  const cls = (k: keyof Form, base: string) => base + (errors[k] ? ' invalid' : '')

  return (
    <Drawer open={state.mode !== 'closed'} title={title} icon={icon} onClose={onClose} footer={footer}>
      {(s.mode === 'new' || s.mode === 'edit') && (
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit() }} noValidate>
          {formError && <div className="form-error">{formError}</div>}
          {field('title', 'Title', <input id="f-title" className={cls('title', 'input')} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Supply of MRI machine" />, true)}
          {field('client', 'Client / issuing entity', <input id="f-client" className={cls('client', 'input')} value={form.client} onChange={(e) => set('client', e.target.value)} placeholder="e.g. Ministry of Health" />, true)}
          <div className="form-row">
            {field('category', 'Category', <select id="f-category" className="select" value={form.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>)}
            {field('region', 'Region', <select id="f-region" className="select" value={form.region} onChange={(e) => set('region', e.target.value as Region)}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select>)}
          </div>
          <div className="form-row">
            {field('status', 'Status', <select id="f-status" className="select" value={form.status} onChange={(e) => set('status', e.target.value as TenderStatus)}>{STATUSES.map((st) => <option key={st}>{st}</option>)}</select>)}
            {field('deadline', 'Submission deadline', <input id="f-deadline" type="date" className={cls('deadline', 'input')} value={form.deadline} onChange={(e) => set('deadline', e.target.value)} />, true)}
          </div>
          <div className="form-row">
            {field('value', 'Estimated value', <input id="f-value" inputMode="decimal" className={cls('value', 'input')} value={form.value} onChange={(e) => set('value', e.target.value)} placeholder="0" />, false, 'In local currency.')}
            {field('owner', 'Owner', <input id="f-owner" className="input" value={form.owner} onChange={(e) => set('owner', e.target.value)} placeholder="Responsible person" />)}
          </div>
          {field('notes', 'Notes', <textarea id="f-notes" className="textarea" value={form.notes} onChange={(e) => set('notes', e.target.value)} />)}
        </form>
      )}

      {viewT && (
        <dl className="detail-list">
          <div className="full">
            <dt>Title</dt>
            <dd className="cell-name" style={{ fontSize: 16 }}>{viewT.title}</dd>
          </div>
          <div><dt>Reference</dt><dd className="mono">{viewT.reference}</dd></div>
          <div><dt>Status</dt><dd><StatusPill tone={statusTone(viewT)}>{statusLabel(viewT)}</StatusPill></dd></div>
          <div><dt>Client</dt><dd>{viewT.client}</dd></div>
          <div><dt>Category</dt><dd>{viewT.category}</dd></div>
          <div><dt>Region</dt><dd>{viewT.region}</dd></div>
          <div><dt>Deadline</dt><dd className="num">{formatDate(viewT.deadline)}</dd></div>
          <div><dt>Estimated value</dt><dd className="num">{formatMoney(viewT.value)}</dd></div>
          <div><dt>Owner</dt><dd>{viewT.owner || '—'}</dd></div>
          <div className="full"><dt>Notes</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{viewT.notes || '—'}</dd></div>
        </dl>
      )}
    </Drawer>
  )
}
