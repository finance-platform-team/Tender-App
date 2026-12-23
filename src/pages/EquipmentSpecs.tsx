// Equipment Specs: the technical specification library, by BOQ package. Read-only.
import { useEffect, useMemo, useState } from 'react'
import { ClipboardList, Download, Library, Package, Search } from 'lucide-react'
import { bySection, isMandatory, listSpecItems, listSpecs, specSheet, type EquipmentSpec, type SpecItem } from '../data/specs'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import { Drawer, EmptyState, StatusPill } from '../components/ui'

const ALL = 'all'
const errText = (e: unknown) => (e as Error).message
type ClassFilter = 'all' | 'mandatory' | 'other'

export function EquipmentSpecs() {
  const [specs, setSpecs] = useState<EquipmentSpec[]>()
  const [loadErr, setLoadErr] = useState<string>()
  const [pkg, setPkg] = useState(ALL)
  const [q, setQ] = useState('')
  const [shown, setShown] = useState<EquipmentSpec>()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let alive = true
    listSpecs().then((s) => { if (alive) setSpecs(s) }).catch((e) => { if (alive) setLoadErr(errText(e)) })
    return () => { alive = false }
  }, [])

  const packages = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of (specs ?? []).flatMap((s) => s.packages)) m.set(p, (m.get(p) ?? 0) + 1)
    return [...m].sort((a, b) => a[0].localeCompare(b[0]))
  }, [specs])

  const needle = q.trim().toLowerCase()
  const rows = (specs ?? [])
    .filter((s) => pkg === ALL || s.packages.includes(pkg))
    .filter((s) => !needle || [s.name, s.deviceName, ...s.packages, ...s.boqNames].some((t) => t.toLowerCase().includes(needle)))

  const view = (s: EquipmentSpec) => { setShown(s); setOpen(true) }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Equipment Specs</h1>
          <p className="page-sub">The technical specification of each equipment, by BOQ package. Shared across every project.</p>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <div className="ws">
        <aside className="table-card ws-tree" aria-label="Packages">
          <div className="ws-tree-head">Packages</div>
          {!specs && !loadErr && <div className="dropdown-empty">Loading…</div>}
          {specs && (
            <div className="ws-dept">
              <button className={`ws-node dept${pkg === ALL ? ' on' : ''}`} onClick={() => setPkg(ALL)}>
                <Library />
                <span className="ws-node-text">All packages<span className="sub">{specs.length} specifications</span></span>
              </button>
              {packages.map(([name, n]) => (
                <button key={name} className={`ws-node${pkg === name ? ' on' : ''}`} onClick={() => setPkg(name)}>
                  <Package />
                  <span className="ws-node-text">{name}<span className="sub">{n} specification{n === 1 ? '' : 's'}</span></span>
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className="table-card">
          <div className="card-head">
            <span className="kpi-icon tint-accent"><ClipboardList /></span>
            <div style={{ minWidth: 0 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{pkg === ALL ? 'All packages' : pkg}</h2>
              <div className="page-sub">{rows.length} specification{rows.length === 1 ? '' : 's'}</div>
            </div>
            <label className="table-search">
              <Search />
              <input className="input" placeholder="Search equipment…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          {!specs && !loadErr && <div className="dropdown-empty">Loading…</div>}
          {specs && rows.length === 0 && (
            <EmptyState icon={<ClipboardList />} title={needle ? 'No matching specification' : 'No specifications yet'} />
          )}
          {rows.length > 0 && (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr><th>Equipment</th>{pkg === ALL && <th>Package</th>}<th className="r">Requirements</th><th className="r">Mandatory</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} onClick={() => view(s)}>
                      <td>
                        <div className="cell-name">{s.name}</div>
                        {s.deviceName && s.deviceName !== s.name && <div className="cell-sub">{s.deviceName}</div>}
                      </td>
                      {pkg === ALL && <td>{s.packages.join(' · ')}</td>}
                      <td className="r">{s.itemCount}</td>
                      <td className="r">{s.mandatoryCount}</td>
                      <td className="r"><button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); view(s) }}><ClipboardList /> View Specs</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <SpecDrawer key={shown?.id ?? 'none'} spec={shown} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

function SpecDrawer({ spec, open, onClose }: { spec?: EquipmentSpec; open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<SpecItem[]>()
  const [err, setErr] = useState<string>()
  const [cls, setCls] = useState<ClassFilter>('all')
  const [q, setQ] = useState('')
  const id = spec?.id

  useEffect(() => {
    if (!id) return
    let alive = true
    listSpecItems(id).then((i) => { if (alive) setItems(i) }).catch((e) => { if (alive) setErr(errText(e)) })
    return () => { alive = false }
  }, [id])

  const mandatory = (items ?? []).filter(isMandatory).length
  const needle = q.trim().toLowerCase()
  const rows = (items ?? [])
    .filter((i) => cls === 'all' || isMandatory(i) === (cls === 'mandatory'))
    .filter((i) => !needle || [i.name, i.description, i.range, i.section].some((t) => t.toLowerCase().includes(needle)))

  // Always the whole specification, whatever is filtered on screen.
  const exportSpec = () => {
    if (!spec || !items) return
    downloadBlob(buildXlsx([specSheet(spec, items)]), `${spec.name.replace(/[\\/:*?"<>|]+/g, '-')}_Specification.xlsx`)
  }

  return (
    <Drawer wide open={open} title={spec?.name ?? 'Specification'} icon={<ClipboardList />} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Close</button>
      <button className="btn btn-primary" onClick={exportSpec} disabled={!items?.length}><Download /> Export to Excel</button>
    </>}>
      {spec && (
        <dl className="spec-about">
          <dt>Device</dt><dd>{spec.deviceName || '—'}</dd>
          <dt>Package</dt><dd>{spec.packages.join(' · ')}</dd>
          {spec.boqNames.length > 0 && <><dt>BOQ equipment</dt><dd>{spec.boqNames.join(' · ')}</dd></>}
          {spec.primaryUse && <><dt>Primary use</dt><dd>{spec.primaryUse}</dd></>}
          {spec.overview && <><dt>Overview</dt><dd>{spec.overview}</dd></>}
        </dl>
      )}
      {err && <div className="form-error" role="alert">{err}</div>}
      {!items && !err && <div className="dropdown-empty">Loading specification…</div>}
      {items && (
        <>
          <div className="spec-tools">
            <div className="segmented">
              <button className={cls === 'all' ? 'on' : ''} onClick={() => setCls('all')}>All ({items.length})</button>
              <button className={cls === 'mandatory' ? 'on' : ''} onClick={() => setCls('mandatory')}>Mandatory ({mandatory})</button>
              <button className={cls === 'other' ? 'on' : ''} onClick={() => setCls('other')}>Optional ({items.length - mandatory})</button>
            </div>
            <label className="table-search">
              <Search />
              <input className="input" placeholder="Search requirements…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          {rows.length === 0 && <div className="dropdown-empty">No matching requirement</div>}
          {rows.length > 0 && (
            <div className="spec-table">
              <table className="data static">
                <thead><tr><th>Ref</th><th>Requirement</th><th>Classification</th><th>Minimum / Acceptable Range</th></tr></thead>
                {bySection(rows).map((g) => (
                  <tbody key={g.items[0].id}>
                    <tr className="spec-section"><th colSpan={4} scope="colgroup">{g.section}</th></tr>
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
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          )}
        </>
      )}
    </Drawer>
  )
}
