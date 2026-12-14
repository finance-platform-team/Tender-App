import type { ReactNode } from 'react'
import { options } from '../data/choices'

export function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}{required && <span className="req">*</span>}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

/** Select for a Dataverse choice; value is the option value as a string, '' for none. */
export function ChoiceSelect({ value, onChange, map, placeholder = 'Select…' }: {
  value: string; onChange: (v: string) => void; map: Record<number, string>; placeholder?: string
}) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options(map).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}
