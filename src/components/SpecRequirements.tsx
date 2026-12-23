// An equipment specification: what it is, and its requirements by section with a Mandatory/Optional filter and search.
import { useState } from 'react'
import { PencilLine, Plus, Search } from 'lucide-react'
import { bySection, isMandatory, type EquipmentSpec, type SpecItem } from '../data/specs'
import { StatusPill } from './ui'

type ClassFilter = 'all' | 'mandatory' | 'other'

export function SpecAbout({ spec }: { spec: EquipmentSpec }) {
  return (
    <dl className="spec-about">
      <dt>Device</dt><dd>{spec.deviceName || '—'}</dd>
      <dt>Package</dt><dd>{spec.packages.join(' · ')}</dd>
      {spec.boqNames.length > 0 && <><dt>BOQ equipment</dt><dd>{spec.boqNames.join(' · ')}</dd></>}
      {spec.primaryUse && <><dt>Primary use</dt><dd>{spec.primaryUse}</dd></>}
      {spec.overview && <><dt>Overview</dt><dd>{spec.overview}</dd></>}
    </dl>
  )
}

/** Read-only without `onAdd` and `onEdit`. */
export function SpecRequirements({ items, onAdd, onEdit }: { items: SpecItem[]; onAdd?: () => void; onEdit?: (i: SpecItem) => void }) {
  const [cls, setCls] = useState<ClassFilter>('all')
  const [q, setQ] = useState('')
  const mandatory = items.filter(isMandatory).length
  const needle = q.trim().toLowerCase()
  const rows = items
    .filter((i) => cls === 'all' || isMandatory(i) === (cls === 'mandatory'))
    .filter((i) => !needle || [i.name, i.description, i.range, i.section].some((t) => t.toLowerCase().includes(needle)))

  return (
    <>
      <div className="spec-tools">
        <div className="segmented">
          <button type="button" className={cls === 'all' ? 'on' : ''} onClick={() => setCls('all')}>All ({items.length})</button>
          <button type="button" className={cls === 'mandatory' ? 'on' : ''} onClick={() => setCls('mandatory')}>Mandatory ({mandatory})</button>
          <button type="button" className={cls === 'other' ? 'on' : ''} onClick={() => setCls('other')}>Optional ({items.length - mandatory})</button>
        </div>
        <label className="table-search">
          <Search />
          <input className="input" placeholder="Search requirements…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {onAdd && <button type="button" className="btn" onClick={onAdd}><Plus /> Add Requirement</button>}
      </div>
      {rows.length === 0 && <div className="dropdown-empty">{items.length ? 'No matching requirement' : 'No requirements yet'}</div>}
      {rows.length > 0 && (
        <div className="spec-table">
          <table className="data static">
            <thead><tr><th>Ref</th><th>Requirement</th><th>Classification</th><th>Minimum / Acceptable Range</th>{onEdit && <th />}</tr></thead>
            {bySection(rows).map((g) => (
              <tbody key={g.items[0].id}>
                <tr className="spec-section"><th colSpan={onEdit ? 5 : 4} scope="colgroup">{g.section || 'No section'}</th></tr>
                {g.items.map((i) => (
                  <tr key={i.id}>
                    <td className="nowrap mono">{i.ref || '—'}</td>
                    <td>
                      <div className="cell-name">{i.name}</div>
                      {i.description && <div className="spec-desc">{i.description}</div>}
                      {i.note && <div className="cell-sub">Tender note: {i.note}</div>}
                    </td>
                    <td><StatusPill tone={isMandatory(i) ? 'ok' : 'none'}>{i.classification}</StatusPill></td>
                    <td className="spec-desc">{i.range || '—'}</td>
                    {onEdit && <td className="r"><button type="button" className="btn btn-ghost" aria-label={`Edit ${i.name}`} onClick={() => onEdit(i)}><PencilLine /> Edit</button></td>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  )
}
