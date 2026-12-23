// Equipment Specs: the technical specification library, by BOQ package, with add and edit.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ClipboardList, Download, Library, Package, PencilLine, Plus, Search } from 'lucide-react'
import {
  DUPLICATE_SPEC_MSG, NO_PACKAGE, lacksSpec, listSpecItems, listSpecs, sameName, nextRef, saveSpec, saveSpecItem, specSheet,
  type EquipmentSpec, type SpecInput, type SpecItem, type SpecItemInput,
} from '../data/specs'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import { Drawer, EmptyState, StatusPill } from '../components/ui'
import { SpecAbout, SpecRequirements } from '../components/SpecRequirements'
import { Field } from '../components/form'
import { useToast } from '../components/hooks'

const ALL = 'all'
const errText = (e: unknown) => (e as Error).message

/** `addName` opens the form for a new specification straight away, starting with that name. */
export function EquipmentSpecs({ addName }: { addName?: string }) {
  const [specs, setSpecs] = useState<EquipmentSpec[]>()
  const [loadErr, setLoadErr] = useState<string>()
  const [pkg, setPkg] = useState(ALL)
  const [q, setQ] = useState('')
  const [shown, setShown] = useState<EquipmentSpec>()
  const [open, setOpen] = useState(addName !== undefined)
  const [opened, setOpened] = useState(0)
  const { toast, node: toastNode } = useToast()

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

  /** Opens a specification, or the form for a new one. */
  const view = (s?: EquipmentSpec) => { setShown(s); setOpened((n) => n + 1); setOpen(true) }

  const onSaveSpec = async (input: SpecInput) => {
    if (specs?.some((s) => s.id !== shown?.id && sameName(s.name, input.name))) throw new Error(DUPLICATE_SPEC_MSG)
    const saved = await saveSpec(shown?.id, input)
    setSpecs((list) => [...(list ?? []).filter((s) => s.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)))
    setShown(saved)
    toast(shown ? `${saved.name} updated` : `${saved.name} added`)
  }

  const onItemSaved = (specId: string, counts: Pick<EquipmentSpec, 'itemCount' | 'mandatoryCount'>, message: string) => {
    setSpecs((list) => list?.map((s) => (s.id === specId ? { ...s, ...counts } : s)))
    toast(message)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Equipment Specs</h1>
          <p className="page-sub">The master list of equipment and its technical specifications, by BOQ package. Shared across every project.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => view()} disabled={!specs}><Plus /> Add Specification</button>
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
                        <span className="cell-name">{s.name}</span>
                        {s.noSpecNeeded ? <> <StatusPill tone="none">No spec needed</StatusPill></> : lacksSpec(s) && <> <StatusPill tone="warn">No spec</StatusPill></>}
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

      <SpecDrawer
        key={`${shown?.id ?? 'new'}-${opened}`} spec={shown} open={open && !!specs} newName={opened === 0 ? addName : undefined} packages={packages.map(([p]) => p).filter((p) => p !== NO_PACKAGE)}
        onClose={() => setOpen(false)} onSaveSpec={onSaveSpec} onItemSaved={onItemSaved}
      />
      {toastNode}
    </div>
  )
}

function SpecDrawer({ spec, open, newName, packages, onClose, onSaveSpec, onItemSaved }: {
  spec?: EquipmentSpec; open: boolean; newName?: string; packages: string[]; onClose: () => void
  onSaveSpec: (i: SpecInput) => Promise<void>
  onItemSaved: (specId: string, counts: Pick<EquipmentSpec, 'itemCount' | 'mandatoryCount'>, message: string) => void
}) {
  // What the drawer shows: the specification, its form, or the form of one requirement.
  const [form, setForm] = useState<'spec' | 'new-item' | SpecItem | undefined>(spec ? undefined : 'spec')
  const [busy, setBusy] = useState(false)
  const [items, setItems] = useState<SpecItem[]>()
  const [err, setErr] = useState<string>()
  const [itemsKey, setItemsKey] = useState(0)
  const id = spec?.id

  useEffect(() => {
    if (!id) return
    let alive = true
    listSpecItems(id).then((i) => { if (alive) setItems(i) }).catch((e) => { if (alive) setErr(errText(e)) })
    return () => { alive = false }
  }, [id])

  // Always the whole specification, whatever is filtered on screen.
  const exportSpec = () => {
    if (!spec || !items) return
    downloadBlob(buildXlsx([specSheet(spec, items)]), `${spec.name.replace(/[\\/:*?"<>|]+/g, '-')}_Specification.xlsx`)
  }

  // Cancel and Escape leave a form for the specification it belongs to.
  const back = () => { if (busy) return; if (spec) setForm(undefined); else onClose() }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try { await work() } finally { setBusy(false) }
  }

  if (form) {
    const item = typeof form === 'object' ? form : undefined
    const title = form === 'spec' ? (spec ? `Edit ${spec.name}` : 'Add Specification') : item ? `Edit ${item.ref} ${item.name}` : 'Add Requirement'
    return (
      <Drawer wide open={open} title={title} icon={<ClipboardList />} onClose={back} footer={<>
        <button className="btn" type="button" onClick={back} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" type="submit" form="spec-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
        {form === 'spec' ? (
          <SpecForm spec={spec} newName={newName} packages={packages} onSave={(i) => run(async () => { await onSaveSpec(i); setForm(undefined) })} />
        ) : (
          <ItemForm item={item} items={items ?? []} onSave={(i) => run(async () => {
            const r = await saveSpecItem(spec!.id, item?.id, i, items ?? [])
            setItems(r.items)
            // A new requirement must not be hidden by a filter.
            if (!item) setItemsKey((n) => n + 1)
            onItemSaved(spec!.id, r.counts, item ? `${i.name.trim()} updated` : `${i.name.trim()} added`)
            setForm(undefined)
          })} />
        )}
      </Drawer>
    )
  }

  return (
    <Drawer wide open={open} title={spec?.name ?? 'Specification'} icon={<ClipboardList />} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Close</button>
      <button className="btn" onClick={() => setForm('spec')}><PencilLine /> Edit Details</button>
      <button className="btn btn-primary" onClick={exportSpec} disabled={!items?.length}><Download /> Export to Excel</button>
    </>}>
      {spec && <SpecAbout spec={spec} />}
      {spec?.noSpecNeeded && <p className="page-sub">This item needs no technical specification.</p>}
      {err && <div className="form-error" role="alert">{err}</div>}
      {!items && !err && <div className="dropdown-empty">Loading specification…</div>}
      {items && (
        <SpecRequirements key={itemsKey} items={items} onAdd={() => setForm('new-item')} onEdit={setForm} />
      )}
    </Drawer>
  )
}

function SpecForm({ spec, newName = '', packages, onSave }: { spec?: EquipmentSpec; newName?: string; packages: string[]; onSave: (i: SpecInput) => Promise<void> }) {
  const [f, setF] = useState<SpecInput>(() => ({
    name: spec?.name ?? newName, package: (spec?.packages ?? []).filter((p) => p !== NO_PACKAGE).join(' / '), deviceName: spec?.deviceName ?? '',
    primaryUse: spec?.primaryUse ?? '', overview: spec?.overview ?? '', boqNames: (spec?.boqNames ?? []).join('\n'), noSpecNeeded: spec?.noSpecNeeded ?? false,
  }))
  const [err, setErr] = useState<string>()
  const set = (k: keyof SpecInput, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) { setErr('Enter the equipment name'); return }
    try { await onSave(f) } catch (ex) { setErr(errText(ex)) }
  }

  return (
    <form id="spec-form" className="form-grid" onSubmit={submit} noValidate>
      <div className="form-row">
        <Field label="Equipment Name" required>
          <input className="input" maxLength={200} value={f.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Package" hint="Pick a package or type a new one. For more than one, put / between them.">
          <input className="input" list="spec-packages" maxLength={200} value={f.package} onChange={(e) => set('package', e.target.value)} />
          <datalist id="spec-packages">{packages.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
      </div>
      <label className="check-field">
        <input type="checkbox" checked={f.noSpecNeeded} onChange={(e) => setF((x) => ({ ...x, noSpecNeeded: e.target.checked }))} />
        <span>No technical specification needed<span className="field-hint" style={{ display: 'block' }}>For simple items such as chairs and cabinets. They are not marked as missing one.</span></span>
      </label>
      <Field label="Device Name"><input className="input" maxLength={500} value={f.deviceName} onChange={(e) => set('deviceName', e.target.value)} /></Field>
      <Field label="Primary Use"><textarea className="textarea" rows={3} maxLength={2000} value={f.primaryUse} onChange={(e) => set('primaryUse', e.target.value)} /></Field>
      <Field label="Overview"><textarea className="textarea" rows={4} maxLength={2000} value={f.overview} onChange={(e) => set('overview', e.target.value)} /></Field>
      <Field label="BOQ Equipment" hint="The equipment names in the BOQ that use this specification, one per line.">
        <textarea className="textarea" rows={3} maxLength={2000} value={f.boqNames} onChange={(e) => set('boqNames', e.target.value)} />
      </Field>
      {err && <div className="form-error" role="alert">{err}</div>}
    </form>
  )
}

function ItemForm({ item, items, onSave }: { item?: SpecItem; items: SpecItem[]; onSave: (i: SpecItemInput) => Promise<void> }) {
  const sections = [...new Set(items.map((i) => i.section).filter(Boolean))]
  const [f, setF] = useState<SpecItemInput>(() => ({
    section: item?.section ?? '', ref: item?.ref ?? '', name: item?.name ?? '', description: item?.description ?? '',
    classification: item?.classification ?? 'Mandatory', range: item?.range ?? '', note: item?.note ?? '',
  }))
  const [refTyped, setRefTyped] = useState(!!item)
  const [err, setErr] = useState<string>()
  const set = (k: keyof SpecItemInput, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  // A new requirement gets the next ref of its section, until the user types one.
  const setSection = (v: string) => { set('section', v); if (!refTyped) set('ref', nextRef(items, v)) }
  // Keeps conditional forms from the tender document, such as "Mandatory if supplied".
  const classes = [...new Set(['Mandatory', 'Optional', ...(item?.classification ? [item.classification] : [])])]

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.section.trim()) { setErr('Enter the section'); return }
    if (!f.name.trim()) { setErr('Enter the requirement'); return }
    try { await onSave(f) } catch (ex) { setErr(errText(ex)) }
  }

  return (
    <form id="spec-form" className="form-grid" onSubmit={submit} noValidate>
      <div className="form-row">
        <Field label="Section" required hint="Pick a section or type a new one.">
          <input className="input" list="spec-sections" maxLength={200} value={f.section} onChange={(e) => setSection(e.target.value)} />
          <datalist id="spec-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Ref"><input className="input mono" maxLength={50} value={f.ref} onChange={(e) => { setRefTyped(true); set('ref', e.target.value) }} /></Field>
      </div>
      <div className="form-row">
        <Field label="Requirement" required><input className="input" maxLength={200} value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Classification">
          <select className="input" value={f.classification} onChange={(e) => set('classification', e.target.value)}>
            {classes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description"><textarea className="textarea" rows={4} maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      <Field label="Minimum / Acceptable Range"><textarea className="textarea" rows={2} maxLength={1000} value={f.range} onChange={(e) => set('range', e.target.value)} /></Field>
      <Field label="Tender Note"><input className="input" maxLength={1000} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      {err && <div className="form-error" role="alert">{err}</div>}
    </form>
  )
}
