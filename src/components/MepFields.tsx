import { Field } from './form'
import type { Mep } from '../data/workspace'

const MEP_TEXT: { k: Exclude<keyof Mep, 'dataPoints' | 'notes'>; label: string; hint?: string }[] = [
  { k: 'powerSupply', label: 'Power Supply', hint: 'e.g. 220V single phase' },
  { k: 'powerConsumption', label: 'Power Consumption', hint: 'e.g. 1.2 kW' },
  { k: 'hotWater', label: 'Hot Water' }, { k: 'coldWater', label: 'Cold Water' },
  { k: 'treatmentWater', label: 'Treatment Water' }, { k: 'o2', label: 'O2 Gas' },
  { k: 'medicalAir', label: 'Medical Air' }, { k: 'scavenging', label: 'Scavenging' },
  { k: 'drain', label: 'Drain' },
]

export function MepFields({ value, onChange }: { value: Mep; onChange: (k: keyof Mep, v: string) => void }) {
  const cells = [
    ...MEP_TEXT.slice(0, 2).map((m) => (
      <Field key={m.k} label={m.label} hint={m.hint}><input className="input" value={value[m.k]} onChange={(e) => onChange(m.k, e.target.value)} maxLength={100} /></Field>
    )),
    <Field key="dataPoints" label="Data Points" hint="Network outlets">
      <input className="input" type="number" min={0} step={1} value={value.dataPoints ?? ''} onChange={(e) => onChange('dataPoints', e.target.value)} />
    </Field>,
    ...MEP_TEXT.slice(2).map((m) => (
      <Field key={m.k} label={m.label}><input className="input" value={value[m.k]} onChange={(e) => onChange(m.k, e.target.value)} maxLength={100} /></Field>
    )),
  ]
  const rows = []
  for (let i = 0; i < cells.length; i += 2) rows.push(<div className="form-row" key={i}>{cells.slice(i, i + 2)}</div>)
  return (
    <>
      {rows}
      <Field label="Notes"><textarea className="input" rows={2} value={value.notes} onChange={(e) => onChange('notes', e.target.value)} maxLength={2000} /></Field>
    </>
  )
}
