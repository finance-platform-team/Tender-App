// Picks an equipment from Equipment Specs: a searchable list, then the chosen one with Change.
import { useEffect, useState } from 'react'
import { PencilLine } from 'lucide-react'
import { listSpecs, type EquipmentSpec } from '../data/specs'
import { Field } from './form'

export function SpecPicker({ label, required, hint, specId, onChange, onOther, otherLabel = 'Other' }: {
  label: string; required?: boolean; hint: string; specId: string
  onChange: (s: EquipmentSpec | undefined) => void
  /** Offers "Other" for equipment that isn't listed, with the text searched for. */
  onOther?: (typed: string) => void
  otherLabel?: string
}) {
  const [specs, setSpecs] = useState<EquipmentSpec[]>()
  const [error, setError] = useState<string>()
  const [q, setQ] = useState('')
  useEffect(() => {
    let alive = true
    listSpecs().then((s) => { if (alive) setSpecs(s) }).catch((e) => { if (alive) setError((e as Error).message) })
    return () => { alive = false }
  }, [])

  if (specId) {
    const spec = specs?.find((s) => s.id === specId)
    return (
      <div className="field">
        <span className="field-label">{label}{required && <span className="req">*</span>}</span>
        <div className="picked-user">
          <span>
            {spec?.name ?? error ?? (specs ? 'No longer in Equipment Specs' : 'Loading…')}
            {spec && <div className="cell-sub">{spec.packages.join(' · ')} · {spec.itemCount} requirements</div>}
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => onChange(undefined)}>Change</button>
        </div>
      </div>
    )
  }

  const typed = q.trim()
  const needle = typed.toLowerCase()
  const found = (specs ?? []).filter((s) => !needle || [s.name, s.deviceName, ...s.packages, ...s.boqNames].some((t) => t.toLowerCase().includes(needle)))
  return (
    <div>
      <Field label={label} required={required} hint={error ?? hint}>
        <input className="input" placeholder="Search Equipment Specs…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
      </Field>
      <div className="spec-pick">
        {!specs && !error && <div className="dropdown-empty">Loading…</div>}
        {specs && found.length === 0 && <div className="dropdown-empty">No matching equipment</div>}
        {found.map((s) => (
          <button type="button" key={s.id} onClick={() => { setQ(''); onChange(s) }}>
            <span className="cell-name">{s.name}</span><span className="cell-sub">{s.packages.join(' · ')}</span>
          </button>
        ))}
      </div>
      {onOther && <button type="button" className="btn" onClick={() => onOther(typed)}><PencilLine /> {otherLabel}{typed && `: “${typed}”`}</button>}
    </div>
  )
}
