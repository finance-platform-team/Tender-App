// Department Equipment Reference: FR-07 (#81271). The governed essential-equipment standard per department.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Boxes, Building, ListChecks, PencilLine, Plus, Search } from 'lucide-react'
import { listDepartmentMasters } from '../data/repo'
import { BASIS, Essentiality, QuantityBasis, label } from '../data/choices'
import {
  DUPLICATE_MSG, createReference, listAllReferences, updateReference, type ReferenceInput,
} from '../data/reference'
import { lacksSpec, listSpecs, type EquipmentSpec } from '../data/specs'
import { EMPTY_MEP, MAX_QTY, getMepRecord, mepError, saveMep, type Mep, type Reference } from '../data/workspace'
import type { DepartmentMaster } from '../data/types'
import { Drawer, EmptyState, StatusPill } from '../components/ui'
import { ChoiceSelect, Field } from '../components/form'
import { MepFields } from '../components/MepFields'
import { SpecPicker } from '../components/SpecPicker'
import { useToast } from '../components/hooks'

const ALL = 'all'
const errText = (e: unknown) => (e as Error).message

export function DepartmentReference({ onAddSpec }: { onAddSpec: (name: string) => void }) {
  const [depts, setDepts] = useState<DepartmentMaster[]>()
  const [refs, setRefs] = useState<Reference[]>()
  const [specs, setSpecs] = useState<EquipmentSpec[]>()
  const [loadErr, setLoadErr] = useState<string>()
  const [deptId, setDeptId] = useState(ALL)
  const [q, setQ] = useState('')
  const [noSpecOnly, setNoSpecOnly] = useState(false)
  const [editing, setEditing] = useState<Reference | 'new'>()
  const [drawerKey, setDrawerKey] = useState(0)
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    let alive = true
    Promise.all([listDepartmentMasters(), listAllReferences(), listSpecs()])
      .then(([d, r, s]) => { if (alive) { setDepts(d); setRefs(r); setSpecs(s) } })
      .catch((e) => { if (alive) setLoadErr(errText(e)) })
    return () => { alive = false }
  }, [])

  const deptName = useMemo(() => new Map((depts ?? []).map((d) => [d.id, d.name])), [depts])
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of refs ?? []) m.set(r.departmentId, (m.get(r.departmentId) ?? 0) + 1)
    return m
  }, [refs])

  const needle = q.trim().toLowerCase()
  const specById = useMemo(() => new Map((specs ?? []).map((s) => [s.id, s])), [specs])
  // Not linked to Equipment Specs yet, or linked to equipment that still waits for its requirements.
  const noSpecFor = (r: Reference) => { const s = r.specId && specById.get(r.specId); return !s || lacksSpec(s) }
  const inDept = (refs ?? []).filter((r) => deptId === ALL || r.departmentId === deptId)
  const noSpec = inDept.filter(noSpecFor).length
  const rows = inDept
    .filter((r) => !noSpecOnly || noSpecFor(r))
    .filter((r) => !needle || [r.name, r.refCode, r.brand, r.model, deptName.get(r.departmentId) ?? ''].some((s) => s.toLowerCase().includes(needle)))
    .sort((a, b) => (deptName.get(a.departmentId) ?? '').localeCompare(deptName.get(b.departmentId) ?? '') || a.name.localeCompare(b.name))

  const open = (r: Reference | 'new') => { setEditing(r); setDrawerKey((k) => k + 1) }

  const onSave = async (input: ReferenceInput, spec?: EquipmentSpec, mep?: Mep) => {
    const existing = editing && editing !== 'new' ? editing : undefined
    // AC-02: one record per department + equipment.
    const clash = (refs ?? []).find((r) => r.id !== existing?.id && r.departmentId === input.departmentId
      && ((!!input.specId && r.specId === input.specId) || r.name.trim().toLowerCase() === input.name.trim().toLowerCase()))
    if (clash) throw new Error(DUPLICATE_MSG)
    const saved = existing ? await updateReference(existing.id, input) : await createReference(input)
    setRefs((list) => existing ? (list ?? []).map((r) => (r.id === saved.id ? saved : r)) : [...(list ?? []), saved])
    if (spec) setSpecs((list) => [...(list ?? []).filter((s) => s.id !== spec.id), spec]) // it may have just been added
    if (mep && input.specId) {
      // The reference is saved; if MEP fails, say so instead of losing it.
      try { await saveMep({ specId: input.specId }, input.name, mep) } catch (ex) {
        throw new Error(`${saved.name} saved, but MEP requirements were not: ${errText(ex)}`)
      }
    }
    if (!existing) setNoSpecOnly(false) // so the new row is not hidden
    if (!existing && deptId !== ALL && deptId !== saved.departmentId) setDeptId(saved.departmentId)
    setEditing(undefined)
    toast(existing ? `${saved.name} updated` : `${saved.name} added to ${deptName.get(saved.departmentId) ?? 'the reference'}`)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Department Equipment Reference</h1>
          <p className="page-sub">The governed essential-equipment standard per department. Every project's Workspace calculates Standardized Qty from it.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => open('new')} disabled={!depts || !specs}><Plus /> Add Reference Equipment</button>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <div className="ws">
        <aside className="table-card ws-tree" aria-label="Departments">
          <div className="ws-tree-head">Departments</div>
          {!depts && !loadErr && <div className="dropdown-empty">Loading…</div>}
          {depts && (
            <div className="ws-dept">
              <button className={`ws-node dept${deptId === ALL ? ' on' : ''}`} onClick={() => setDeptId(ALL)}>
                <ListChecks />
                <span className="ws-node-text">All departments<span className="sub">{refs?.length ?? 0} equipment</span></span>
              </button>
              {depts.map((d) => (
                <button key={d.id} className={`ws-node${deptId === d.id ? ' on' : ''}`} onClick={() => setDeptId(d.id)}>
                  <Building />
                  <span className="ws-node-text">{d.name}<span className="sub">{counts.get(d.id) ?? 0} equipment</span></span>
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className="table-card">
          <div className="card-head">
            <span className="kpi-icon tint-accent"><Boxes /></span>
            <div style={{ minWidth: 0 }}>
              <h2 className="section-title" style={{ margin: 0 }}>{deptId === ALL ? 'All departments' : deptName.get(deptId)}</h2>
              <div className="page-sub">{rows.length} reference equipment</div>
            </div>
            <div className="segmented">
              <button className={noSpecOnly ? '' : 'on'} onClick={() => setNoSpecOnly(false)}>All ({inDept.length})</button>
              <button className={noSpecOnly ? 'on' : ''} onClick={() => setNoSpecOnly(true)}>No spec ({noSpec})</button>
            </div>
            <label className="table-search">
              <Search />
              <input className="input" placeholder="Search equipment or ID…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          {!refs && !loadErr && <div className="dropdown-empty">Loading…</div>}
          {refs && rows.length === 0 && (
            <EmptyState icon={<Boxes />} title={needle ? 'No matching equipment' : noSpecOnly && inDept.length ? 'Every equipment has a specification' : 'No reference equipment yet'}
              action={!needle && !inDept.length ? <button className="btn" onClick={() => open('new')}><Plus /> Add Reference Equipment</button> : undefined}>
              {!needle && !inDept.length && 'Define the essential equipment and quantity basis for this department.'}
            </EmptyState>
          )}
          {rows.length > 0 && (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Ref ID</th><th>Equipment</th>{deptId === ALL && <th>Department</th>}<th>Essentiality</th>
                    <th>Quantity Basis</th><th className="r">Standard Qty</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} onClick={() => open(r)}>
                      <td className="nowrap mono">{r.refCode || '—'}</td>
                      <td>
                        <span className="cell-name">{r.name}</span>
                        {noSpecFor(r) && <> <StatusPill tone="warn">No spec</StatusPill></>}
                      </td>
                      {deptId === ALL && <td>{deptName.get(r.departmentId) ?? '—'}</td>}
                      <td>{r.essentiality != null
                        ? <StatusPill tone={label(Essentiality, r.essentiality) === 'Essential' ? 'ok' : 'none'}>{label(Essentiality, r.essentiality)}</StatusPill>
                        : '—'}</td>
                      <td>{label(QuantityBasis, r.quantityBasis) || '—'}</td>
                      <td className="r">{r.standardQty}</td>
                      <td className="r"><button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); open(r) }}><PencilLine /> Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ReferenceDrawer
        key={drawerKey} open={!!editing} reference={editing === 'new' ? undefined : editing}
        defaultDept={deptId === ALL ? '' : deptId} depts={depts ?? []}
        onClose={() => setEditing(undefined)} onSave={onSave} onAddSpec={onAddSpec}
      />
      {toastNode}
    </div>
  )
}

function ReferenceDrawer({ open, reference, defaultDept, depts, onClose, onSave, onAddSpec }: {
  open: boolean; reference?: Reference; defaultDept: string; depts: DepartmentMaster[]
  onClose: () => void; onSave: (i: ReferenceInput, spec?: EquipmentSpec, mep?: Mep) => Promise<void>; onAddSpec: (name: string) => void
}) {
  const [f, setF] = useState(() => ({
    dept: reference?.departmentId ?? defaultDept,
    spec: reference?.specId ?? '',
    ess: reference?.essentiality != null ? String(reference.essentiality) : '932100000',
    basis: reference?.quantityBasis != null ? String(reference.quantityBasis) : String(BASIS.PerBed),
    qty: reference ? String(reference.standardQty) : '1',
    brand: reference?.brand ?? '',
    model: reference?.model ?? '',
  }))
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (!busy) onClose() }
  const linkedSpec = reference?.specId, assetId = reference?.equipmentId

  const [spec, setSpec] = useState<EquipmentSpec>()
  // Equipment added before Equipment Specs became the master list can still be edited before it is linked.
  const mustPick = !reference || !!reference.specId

  // MEP belongs to the equipment, so it is loaded for whichever equipment is selected.
  const [mep, setMep] = useState<{ specId: string; loaded: Mep; value: Mep; error?: string }>()
  useEffect(() => {
    if (!f.spec) return
    let alive = true
    const load = async () => {
      const own = await getMepRecord({ specId: f.spec })
      // Linking earlier equipment brings the MEP it had, unless the chosen equipment has its own.
      const earlier = !own && !linkedSpec && assetId ? await getMepRecord({ equipmentId: assetId }) : undefined
      return { specId: f.spec, loaded: own?.mep ?? EMPTY_MEP, value: (own ?? earlier)?.mep ?? EMPTY_MEP }
    }
    load().then((m) => { if (alive) setMep(m) })
      .catch((e) => { if (alive) setMep({ specId: f.spec, loaded: EMPTY_MEP, value: EMPTY_MEP, error: errText(e) }) })
    return () => { alive = false }
  }, [f.spec, linkedSpec, assetId])
  const mepReady = !!f.spec && mep?.specId === f.spec && !mep.error
  const setM = (k: keyof Mep, v: string) => setMep((m) => m && ({
    ...m, value: { ...m.value, [k]: k === 'dataPoints' ? (v.trim() === '' ? undefined : Number(v)) : v },
  }))
  const mepChanged = mepReady && JSON.stringify(mep!.value) !== JSON.stringify(mep!.loaded)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.dept) { setErr('Select the department'); return }
    if (mustPick && !f.spec) { setErr('Enter the controlled equipment name'); return } // AC-01
    const qty = Number(f.qty)
    if (f.qty.trim() === '' || !(qty > 0)) { setErr('Standard Quantity must be more than 0'); return }
    if (qty > MAX_QTY) { setErr(`Standard Quantity can't be more than ${MAX_QTY.toLocaleString('en-US')}`); return }
    if (f.spec && mep?.specId !== f.spec) { setErr('The MEP requirements are still loading. Try again in a moment'); return }
    const bad = mepReady && mepError(mep!.value)
    if (bad) { setErr(bad); return }
    setBusy(true)
    try {
      await onSave({
        departmentId: f.dept, specId: f.spec || undefined, name: spec?.name ?? reference?.name ?? '',
        essentiality: f.ess ? Number(f.ess) : undefined, quantityBasis: f.basis ? Number(f.basis) : undefined,
        standardQty: qty, brand: f.brand, model: f.model,
      }, spec, mepChanged ? mep!.value : undefined)
    } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title={reference ? `Edit ${reference.name}` : 'Add Reference Equipment'} icon={<Boxes />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="ref-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <form id="ref-form" className="form-grid" onSubmit={submit} noValidate>
        {reference && (
          <Field label="System ID" hint="Generated by the system and kept on every edit.">
            <input className="input mono" value={reference.refCode || '—'} readOnly disabled />
          </Field>
        )}
        <Field label="Department" required>
          <select className="input" value={f.dept} onChange={(e) => set('dept', e.target.value)}>
            <option value="">Select a department…</option>
            {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <SpecPicker label="Equipment Name" required={mustPick} specId={f.spec} onChange={(s) => { setSpec(s); set('spec', s?.id ?? '') }}
          hint={mustPick ? 'From Equipment Specs, the master list.' : `Now “${reference!.name}”. Pick it from Equipment Specs to show its specification in every project.`}
          onAddSpec={onAddSpec} />
        <Field label="Essentiality"><ChoiceSelect value={f.ess} onChange={(v) => set('ess', v)} map={Essentiality} /></Field>
        <div className="form-row">
          <Field label="Quantity Basis"><ChoiceSelect value={f.basis} onChange={(v) => set('basis', v)} map={QuantityBasis} /></Field>
          <Field label="Standard Quantity" required hint={f.basis === String(BASIS.PerBed) ? 'Per bed, e.g. 1 = one per bed' : undefined}>
            <input className="input" type="number" min={0} step="any" value={f.qty} onChange={(e) => set('qty', e.target.value)} />
          </Field>
        </div>

        <div className="form-section">
          <h3 className="section-title">MEP Requirements</h3>
          <p className="page-sub" style={{ margin: 0 }}>
            What the room must provide for this equipment. It belongs to the equipment, so it applies in every department that uses it. Leave all empty for none.
          </p>
        </div>
        {!f.spec ? <div className="readiness-note" style={{ padding: 0 }}>Select the equipment first.</div>
          : mep?.specId !== f.spec ? <div className="readiness-note" style={{ padding: 0 }}>Loading MEP requirements…</div>
          : mep.error ? <div className="form-error" role="alert">{mep.error}</div>
          : <MepFields value={mep.value} onChange={setM} />}

        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}
