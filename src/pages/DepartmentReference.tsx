// Department Equipment Reference: FR-07 (#81271). The governed essential-equipment standard per department.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Boxes, Building, ListChecks, PencilLine, Plus, Search } from 'lucide-react'
import { listDepartmentMasters } from '../data/repo'
import { BASIS, Essentiality, QuantityBasis, label } from '../data/choices'
import {
  DUPLICATE_MSG, assetName, createReference, listAllReferences, listAssets, updateReference, type Asset, type ReferenceInput,
} from '../data/reference'
import { EMPTY_MEP, getMepRecord, saveMep, type Mep, type Reference } from '../data/workspace'
import type { DepartmentMaster } from '../data/types'
import { Drawer, EmptyState, StatusPill } from '../components/ui'
import { ChoiceSelect, Field } from '../components/form'
import { MepFields } from '../components/MepFields'
import { useToast } from '../components/hooks'

const ALL = 'all'
const errText = (e: unknown) => (e as Error).message

export function DepartmentReference() {
  const [depts, setDepts] = useState<DepartmentMaster[]>()
  const [refs, setRefs] = useState<Reference[]>()
  const [assets, setAssets] = useState<Asset[]>()
  const [loadErr, setLoadErr] = useState<string>()
  const [deptId, setDeptId] = useState(ALL)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Reference | 'new'>()
  const [drawerKey, setDrawerKey] = useState(0)
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    let alive = true
    Promise.all([listDepartmentMasters(), listAllReferences(), listAssets()])
      .then(([d, r, a]) => { if (alive) { setDepts(d); setRefs(r); setAssets(a) } })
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
  const rows = (refs ?? [])
    .filter((r) => deptId === ALL || r.departmentId === deptId)
    .filter((r) => !needle || [r.name, r.refCode, r.brand, r.model, deptName.get(r.departmentId) ?? ''].some((s) => s.toLowerCase().includes(needle)))
    .sort((a, b) => (deptName.get(a.departmentId) ?? '').localeCompare(deptName.get(b.departmentId) ?? '') || a.name.localeCompare(b.name))

  const open = (r: Reference | 'new') => { setEditing(r); setDrawerKey((k) => k + 1) }

  const onSave = async (input: ReferenceInput, mep?: Mep) => {
    const existing = editing && editing !== 'new' ? editing : undefined
    // AC-02: one record per department + equipment.
    const clash = (refs ?? []).find((r) => r.id !== existing?.id && r.departmentId === input.departmentId
      && (r.equipmentId === input.equipmentId || r.name.trim().toLowerCase() === input.name.trim().toLowerCase()))
    if (clash) throw new Error(DUPLICATE_MSG)
    const saved = existing ? await updateReference(existing.id, input) : await createReference(input)
    setRefs((list) => existing ? (list ?? []).map((r) => (r.id === saved.id ? saved : r)) : [...(list ?? []), saved])
    if (mep) {
      // The reference is saved; if MEP fails, say so instead of losing it.
      try { await saveMep({ equipmentId: input.equipmentId }, input.name, mep) } catch (ex) {
        throw new Error(`${saved.name} saved, but MEP requirements were not: ${errText(ex)}`)
      }
    }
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
          <button className="btn btn-primary" onClick={() => open('new')} disabled={!depts || !assets}><Plus /> Add Reference Equipment</button>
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
            <label className="table-search">
              <Search />
              <input className="input" placeholder="Search equipment, ID, brand…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          {!refs && !loadErr && <div className="dropdown-empty">Loading…</div>}
          {refs && rows.length === 0 && (
            <EmptyState icon={<Boxes />} title={needle ? 'No matching equipment' : 'No reference equipment yet'}
              action={!needle ? <button className="btn" onClick={() => open('new')}><Plus /> Add Reference Equipment</button> : undefined}>
              {!needle && 'Define the essential equipment, quantity basis and preferred brand/model for this department.'}
            </EmptyState>
          )}
          {rows.length > 0 && (
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Ref ID</th><th>Equipment</th>{deptId === ALL && <th>Department</th>}<th>Essentiality</th>
                    <th>Quantity Basis</th><th className="r">Standard Qty</th><th>Brand / Model</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} onClick={() => open(r)}>
                      <td className="nowrap mono">{r.refCode || '—'}</td>
                      <td className="cell-name">{r.name}</td>
                      {deptId === ALL && <td>{deptName.get(r.departmentId) ?? '—'}</td>}
                      <td>{r.essentiality != null
                        ? <StatusPill tone={label(Essentiality, r.essentiality) === 'Essential' ? 'ok' : 'none'}>{label(Essentiality, r.essentiality)}</StatusPill>
                        : '—'}</td>
                      <td>{label(QuantityBasis, r.quantityBasis) || '—'}</td>
                      <td className="r">{r.standardQty}</td>
                      <td>{[r.brand, r.model].filter(Boolean).join(' · ') || '—'}</td>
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
        defaultDept={deptId === ALL ? '' : deptId} depts={depts ?? []} assets={assets ?? []}
        onClose={() => setEditing(undefined)} onSave={onSave}
      />
      {toastNode}
    </div>
  )
}

function ReferenceDrawer({ open, reference, defaultDept, depts, assets, onClose, onSave }: {
  open: boolean; reference?: Reference; defaultDept: string; depts: DepartmentMaster[]; assets: Asset[]
  onClose: () => void; onSave: (i: ReferenceInput, mep?: Mep) => Promise<void>
}) {
  const [f, setF] = useState(() => ({
    dept: reference?.departmentId ?? defaultDept,
    asset: reference?.equipmentId ?? '',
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

  // MEP belongs to the equipment, so it is loaded for whichever equipment is selected.
  const [mep, setMep] = useState<{ assetId: string; loaded: Mep; value: Mep; error?: string }>()
  useEffect(() => {
    if (!f.asset) return
    let alive = true
    getMepRecord({ equipmentId: f.asset })
      .then((r) => { if (alive) setMep({ assetId: f.asset, loaded: r?.mep ?? EMPTY_MEP, value: r?.mep ?? EMPTY_MEP }) })
      .catch((e) => { if (alive) setMep({ assetId: f.asset, loaded: EMPTY_MEP, value: EMPTY_MEP, error: errText(e) }) })
    return () => { alive = false }
  }, [f.asset])
  const mepReady = !!f.asset && mep?.assetId === f.asset && !mep.error
  const setM = (k: keyof Mep, v: string) => setMep((m) => m && ({
    ...m, value: { ...m.value, [k]: k === 'dataPoints' ? (v.trim() === '' ? undefined : Number(v)) : v },
  }))
  const mepChanged = mepReady && JSON.stringify(mep!.value) !== JSON.stringify(mep!.loaded)

  const pickAsset = (id: string) => {
    const a = assets.find((x) => x.id === id)
    // Brand / Model start from the asset master; the planner can change the preferred ones.
    setF((x) => ({ ...x, asset: id, brand: x.brand || a?.manufacturer || '', model: x.model || a?.model || '' }))
    setErr(undefined)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const asset = assets.find((a) => a.id === f.asset)
    if (!asset) { setErr('Enter the controlled equipment name'); return } // AC-01
    if (!f.dept) { setErr('Select the department'); return }
    const qty = Number(f.qty)
    if (f.qty.trim() === '' || !(qty > 0)) { setErr('Standard Quantity must be more than 0'); return }
    const dp = mep?.value.dataPoints
    if (dp != null && !(Number.isInteger(dp) && dp >= 0)) { setErr('Data Points must be a whole number, 0 or more'); return }
    setBusy(true)
    try {
      await onSave({
        departmentId: f.dept, equipmentId: asset.id, name: assetName(asset),
        essentiality: f.ess ? Number(f.ess) : undefined, quantityBasis: f.basis ? Number(f.basis) : undefined,
        standardQty: qty, brand: f.brand, model: f.model,
      }, mepChanged ? mep!.value : undefined)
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
        <Field label="Equipment Name" required hint="From the controlled equipment master.">
          <select className="input" value={f.asset} onChange={(e) => pickAsset(e.target.value)}>
            <option value="">Select equipment…</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{assetName(a)}{a.equipmentName ? ` — ${a.code}` : ''}</option>)}
          </select>
        </Field>
        <Field label="Essentiality"><ChoiceSelect value={f.ess} onChange={(v) => set('ess', v)} map={Essentiality} /></Field>
        <div className="form-row">
          <Field label="Quantity Basis"><ChoiceSelect value={f.basis} onChange={(v) => set('basis', v)} map={QuantityBasis} /></Field>
          <Field label="Standard Quantity" required hint={f.basis === String(BASIS.PerBed) ? 'Per bed, e.g. 1 = one per bed' : undefined}>
            <input className="input" type="number" min={0} step="any" value={f.qty} onChange={(e) => set('qty', e.target.value)} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Preferred Brand"><input className="input" value={f.brand} onChange={(e) => set('brand', e.target.value)} maxLength={100} /></Field>
          <Field label="Preferred Model"><input className="input" value={f.model} onChange={(e) => set('model', e.target.value)} maxLength={100} /></Field>
        </div>

        <div className="form-section">
          <h3 className="section-title">MEP Requirements</h3>
          <p className="page-sub" style={{ margin: 0 }}>
            What the room must provide for this equipment. It belongs to the equipment, so it applies in every department that uses it. Leave all empty for none.
          </p>
        </div>
        {!f.asset ? <div className="readiness-note" style={{ padding: 0 }}>Select the equipment first.</div>
          : mep?.assetId !== f.asset ? <div className="readiness-note" style={{ padding: 0 }}>Loading MEP requirements…</div>
          : mep.error ? <div className="form-error" role="alert">{mep.error}</div>
          : <MepFields value={mep.value} onChange={setM} />}

        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}
