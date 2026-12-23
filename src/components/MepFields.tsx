import { Field } from './form'
import type { Mep } from '../data/workspace'

const POWER_SUPPLY = ['220V Single Phase', '380V Three Phase', 'None']
const NEEDED = ['Required', 'Not Required']

const SERVICES: { k: Exclude<keyof Mep, 'dataPoints' | 'notes' | 'powerSupply' | 'powerConsumption'>; label: string }[] = [
  { k: 'hotWater', label: 'Hot Water' }, { k: 'coldWater', label: 'Cold Water' },
  { k: 'treatmentWater', label: 'Treatment Water' }, { k: 'o2', label: 'O2 Gas' },
  { k: 'medicalAir', label: 'Medical Air' }, { k: 'scavenging', label: 'Scavenging' },
  { k: 'drain', label: 'Drain' },
]

/** Power Consumption is stored with its unit ("1.2 kW"), so reports read on their own. */
const kw = (stored: string) => stored.replace(/\s*kW$/i, '')

export function MepFields({ value, onChange }: { value: Mep; onChange: (k: keyof Mep, v: string) => void }) {
  const pick = (k: keyof Mep, label: string, list: string[]) => {
    const v = String(value[k] ?? '')
    return (
      <Field key={k} label={label}>
        <select className="input" value={v} onChange={(e) => onChange(k, e.target.value)}>
          <option value="">Not set</option>
          {/* A value typed before the lists existed stays until another one is picked. */}
          {(v && !list.includes(v) ? [v, ...list] : list).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </Field>
    )
  }
  const power = kw(value.powerConsumption)
  const typed = power !== '' && Number.isNaN(Number(power))
  const cells = [
    pick('powerSupply', 'Power Supply', POWER_SUPPLY),
    <Field key="powerConsumption" label="Power Consumption (kW)" hint={typed ? `Typed earlier: ${value.powerConsumption}` : undefined}>
      <input className="input" type="number" min={0} step="any" value={typed ? '' : power} onChange={(e) => onChange('powerConsumption', e.target.value ? `${e.target.value} kW` : '')} />
    </Field>,
    <Field key="dataPoints" label="Data Points" hint="Network outlets">
      <input className="input" type="number" min={0} step={1} value={value.dataPoints ?? ''} onChange={(e) => onChange('dataPoints', e.target.value)} />
    </Field>,
    ...SERVICES.map((m) => pick(m.k, m.label, NEEDED)),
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
