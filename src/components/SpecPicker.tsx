// Picks an equipment from Equipment Specs: a searchable list, then the chosen one with Change.
import { useEffect, useState } from 'react'
import { PencilLine, Plus } from 'lucide-react'
import { addByName, listSpecs, sameName, type EquipmentSpec } from '../data/specs'
import { Field } from './form'

export function SpecPicker({ label, required, hint, specId, onChange, onAddSpec }: {
  label: string; required?: boolean; hint: string; specId: string
  onChange: (s: EquipmentSpec | undefined) => void
  /** Goes to write the specification of equipment that isn't listed. Without it, the name is added and the specification follows later. */
  onAddSpec?: (typed: string) => void
}) {
  const [specs, setSpecs] = useState<EquipmentSpec[]>()
  const [error, setError] = useState<string>()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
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
            {spec && <div className="cell-sub">{spec.noSpecNeeded ? 'No specification needed' : `${spec.packages.join(' · ')} · ${spec.itemCount} requirements`}</div>}
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => onChange(undefined)}>Change</button>
        </div>
      </div>
    )
  }

  const typed = q.trim()
  const needle = typed.toLowerCase()
  const found = (specs ?? []).filter((s) => !needle || [s.name, s.deviceName, ...s.packages, ...s.boqNames].some((t) => t.toLowerCase().includes(needle)))
  // Equipment that isn't listed is added to Equipment Specs, never typed only here, so the list stays the one master.
  const isNew = !!specs && !!typed && !specs.some((s) => sameName(s.name, typed))
  const add = async (noSpecNeeded: boolean) => {
    setAdding(true); setError(undefined)
    try {
      const item = await addByName(typed, noSpecNeeded)
      setSpecs((list) => [...(list ?? []), item]); setQ(''); onChange(item)
    } catch (e) { setError((e as Error).message) } finally { setAdding(false) }
  }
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
            <span className="cell-name">{s.name}</span><span className="cell-sub">{s.noSpecNeeded ? 'No specification needed' : s.packages.join(' · ')}</span>
          </button>
        ))}
      </div>
      {!isNew ? <div className="field-hint">Not listed? Type its name to add it.</div> : (
        <div className="spec-pick-add">
          <button type="button" className="btn" disabled={adding} onClick={() => void add(true)}><Plus /> Add “{typed}”, no specification needed</button>
          <button type="button" className="btn" disabled={adding} onClick={() => { if (onAddSpec) onAddSpec(typed); else void add(false) }}>
            <PencilLine /> Add “{typed}” {onAddSpec ? 'and write its specification' : 'now, specification later'}
          </button>
        </div>
      )}
    </div>
  )
}
