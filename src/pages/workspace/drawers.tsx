import { useEffect, useState, type FormEvent } from 'react'
import { Boxes, Building, Check, DoorOpen, Ban, Pencil, PencilLine, Plus, Wrench, X } from 'lucide-react'
import { listDepartmentMasters } from '../../data/repo'
import { EquipmentType, Essentiality, QuantityBasis, label } from '../../data/choices'
import {
  EMPTY_MEP, MAX_BEDS, getMep, getMepRecord, listReferences, standardQty, type ManualLineInput, type Mep, type Reference, type RoomInput,
} from '../../data/workspace'
import { deptTitle, type DepartmentMaster, type EquipmentLine, type ProjectDepartment, type Room } from '../../data/types'
import { Drawer, EmptyState, StatusPill } from '../../components/ui'
import { ChoiceSelect, Field } from '../../components/form'
import { MepFields } from '../../components/MepFields'

const errText = (e: unknown) => (e as Error).message

/* ---------- FR-04a: add department ---------- */

export function DepartmentDrawer({ open, existing, onClose, onSave }: {
  open: boolean; existing: ProjectDepartment[]; onClose: () => void
  onSave: (master: DepartmentMaster, floor: string, label: string) => Promise<void>
}) {
  const [masters, setMasters] = useState<DepartmentMaster[]>()
  const [loadErr, setLoadErr] = useState<string>()
  const [deptId, setDeptId] = useState('')
  const [floor, setFloor] = useState('')
  const [tag, setTag] = useState('')
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || masters) return
    let alive = true
    listDepartmentMasters().then((m) => { if (alive) setMasters(m) }).catch((e) => { if (alive) setLoadErr(errText(e)) })
    return () => { alive = false }
  }, [open, masters])

  const reset = () => { setDeptId(''); setFloor(''); setTag(''); setErr(undefined) }
  const close = () => { if (busy) return; reset(); onClose() }
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const m = masters?.find((x) => x.id === deptId)
    if (!m) { setErr('Enter a department name to continue'); return } // AC-02
    // The same department may appear more than once when the floor or the label tells them apart.
    if (existing.some((d) => d.departmentId === m.id && same(d.floor, floor) && same(d.label, tag))) {
      setErr(`${[m.name, tag.trim()].filter(Boolean).join(' – ')}${floor.trim() ? ` on ${floor.trim()}` : ''} is already in this project. Give it a different label or floor.`); return
    }
    setBusy(true)
    try { await onSave(m, floor, tag); reset() } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title="Add Department" icon={<Building />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="dept-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <form id="dept-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Department Name" required hint="From the governed department list (System Tag: Tender).">
          <select className="input" value={deptId} onChange={(e) => { setDeptId(e.target.value); setErr(undefined) }} disabled={!masters}>
            <option value="">{masters ? 'Select a department…' : loadErr ? 'Could not load departments' : 'Loading…'}</option>
            {masters?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Label" hint='Optional. Tells two of the same department apart, e.g. "East Wing" or "Pediatric".'>
          <input className="input" value={tag} onChange={(e) => { setTag(e.target.value); setErr(undefined) }} maxLength={100} />
        </Field>
        <Field label="Floor" hint='For example "2nd Floor"'>
          <input className="input" value={floor} onChange={(e) => { setFloor(e.target.value); setErr(undefined) }} maxLength={50} />
        </Field>
        {(err || loadErr) && <div className="form-error" role="alert">{err ?? loadErr}</div>}
      </form>
    </Drawer>
  )
}

/* ---------- FR-04b: add / edit room ---------- */

export function RoomDrawer({ open, room, department, existingRooms, onClose, onSave, onAdd, onAddDone }: {
  open: boolean; room?: Room; department?: ProjectDepartment; existingRooms: Room[]; onClose: () => void
  /** Edit mode: saves the one room. */
  onSave: (input: RoomInput) => Promise<void>
  /** Add mode: creates one room; called once per row, in order. */
  onAdd: (input: RoomInput) => Promise<Room>
  /** Add mode: every row was created. */
  onAddDone: (created: Room[]) => void
}) {
  if (!room) return <AddRoomsDrawer open={open} department={department} existingRooms={existingRooms} onClose={onClose} onAdd={onAdd} onDone={onAddDone} />
  return <EditRoomDrawer open={open} room={room} onClose={onClose} onSave={onSave} />
}

type RoomRow = { key: number; mark: string; beds: string; spot: string }

/** "ICU-201" → "ICU-202", "R9" → "R10", "Store" → "" (no number to continue). */
const nextMark = (mark: string) => {
  const m = mark.trim().match(/^(.*?)(\d+)$/)
  if (!m) return ''
  const n = String(Number(m[2]) + 1)
  return m[1] + n.padStart(m[2].length, '0')
}

/** Several rooms in one go: one row per room; Save creates them all. */
function AddRoomsDrawer({ open, department, existingRooms, onClose, onAdd, onDone }: {
  open: boolean; department?: ProjectDepartment; existingRooms: Room[]; onClose: () => void
  onAdd: (input: RoomInput) => Promise<Room>; onDone: (created: Room[]) => void
}) {
  const [rows, setRows] = useState<RoomRow[]>([{ key: 0, mark: '', beds: '0', spot: '' }])
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [nextKey, setNextKey] = useState(1)
  const close = () => { if (busy) return; setErr(undefined); onClose() }
  const setRow = (key: number, k: 'mark' | 'beds' | 'spot', v: string) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [k]: v } : r))); setErr(undefined) }
  const addRow = () => {
    const last = rows[rows.length - 1]
    // Continue the numbering and copy the bed count, so a run of similar rooms is quick to enter.
    setRows((rs) => [...rs, { key: nextKey, mark: last ? nextMark(last.mark) : '', beds: last?.beds ?? '0', spot: '' }])
    setNextKey((k) => k + 1)
    setErr(undefined)
  }
  const removeRow = (key: number) => { setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs)); setErr(undefined) }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const filled = rows.filter((r) => r.mark.trim() || r.spot.trim())
    if (!filled.length) { setErr('Enter a room mark to continue'); return }
    const taken = new Set(existingRooms.filter((r) => r.projectDepartmentId === department?.id).map((r) => r.roomMark.trim().toLowerCase()))
    const seen = new Set<string>()
    for (const r of filled) {
      const label = `Row ${rows.indexOf(r) + 1}`
      const mark = r.mark.trim()
      if (!mark) { setErr(`${label}: enter a room mark`); return }
      const beds = Number(r.beds)
      if (r.beds.trim() === '' || !Number.isInteger(beds) || beds < 0 || beds > MAX_BEDS) { setErr(`${label} (${mark}): bed count must be between 0 and 300`); return } // AC-02/03
      const k = mark.toLowerCase()
      if (taken.has(k)) { setErr(`${mark} already exists in ${department ? deptTitle(department) : 'this department'}`); return }
      if (seen.has(k)) { setErr(`${mark} is entered twice`); return }
      seen.add(k)
    }
    setBusy(true)
    const created: Room[] = []
    try {
      for (const r of filled) {
        created.push(await onAdd({ roomMark: r.mark, remarkableSpot: r.spot, beds: Number(r.beds) }))
        // Drop the saved row at once, so a failure further down never re-creates it on retry.
        setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))
      }
      onDone(created)
    } catch (ex) {
      setErr(`${created.length ? `${created.length} room${created.length === 1 ? '' : 's'} saved. ` : ''}${errText(ex)}`)
    } finally { setBusy(false) }
  }

  const count = rows.filter((r) => r.mark.trim()).length
  return (
    <Drawer open={open} title={`Add Rooms${department ? ` to ${deptTitle(department)}` : ''}`} icon={<DoorOpen />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="room-form" disabled={busy}>
        {busy ? 'Saving…' : count > 1 ? `Save ${count} Rooms` : 'Save'}
      </button>
    </>}>
      <form id="room-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="field-hint">Add one row per room. Bed count is 0 to 300; Per-Bed equipment quantities follow it.</div>
        <div className="room-rows">
          <div className="room-row head" aria-hidden="true">
            <span>Room Mark *</span><span>Beds *</span><span>Remarkable Spot</span><span />
          </div>
          {rows.map((r, i) => (
            <div className="room-row" key={r.key}>
              <input className="input" value={r.mark} onChange={(e) => setRow(r.key, 'mark', e.target.value)} maxLength={100}
                placeholder={i === 0 ? 'ICU-201' : ''} aria-label={`Room ${i + 1} mark`} autoFocus={i === rows.length - 1} disabled={busy} />
              <input className="input" type="number" min={0} max={MAX_BEDS} step={1} value={r.beds} onChange={(e) => setRow(r.key, 'beds', e.target.value)}
                aria-label={`Room ${i + 1} beds`} disabled={busy} />
              <input className="input" value={r.spot} onChange={(e) => setRow(r.key, 'spot', e.target.value)} maxLength={200}
                aria-label={`Room ${i + 1} remarkable spot`} disabled={busy} />
              <button type="button" className="btn btn-ghost icon-btn" onClick={() => removeRow(r.key)} disabled={busy || rows.length === 1}
                aria-label={`Remove room ${i + 1}`} title="Remove row"><X /></button>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-ghost" onClick={addRow} disabled={busy} style={{ justifySelf: 'start' }}><Plus /> Add another room</button>
        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}

function EditRoomDrawer({ open, room, onClose, onSave }: {
  open: boolean; room: Room; onClose: () => void; onSave: (input: RoomInput) => Promise<void>
}) {
  const init = () => ({ mark: room.roomMark, spot: room.remarkableSpot, beds: String(room.beds) })
  const [f, setF] = useState(init)
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const set = (k: keyof ReturnType<typeof init>, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (busy) return; setErr(undefined); onClose() }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.mark.trim()) { setErr('Enter a room mark to continue'); return }
    const beds = Number(f.beds)
    if (f.beds.trim() === '' || !Number.isInteger(beds) || beds < 0 || beds > MAX_BEDS) { setErr('Bed count must be between 0 and 300'); return } // AC-02/03
    setBusy(true)
    try { await onSave({ roomMark: f.mark, remarkableSpot: f.spot, beds }) } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title={`Edit Room ${room.roomMark}`} icon={<DoorOpen />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="room-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <form id="room-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Room Mark" required hint='For example "ICU-201"'>
          <input className="input" value={f.mark} onChange={(e) => set('mark', e.target.value)} maxLength={100} autoFocus />
        </Field>
        <Field label="No. of Beds" required hint="0 to 300. Per-Bed equipment quantities follow this number.">
          <input className="input" type="number" min={0} max={MAX_BEDS} step={1} value={f.beds} onChange={(e) => set('beds', e.target.value)} />
        </Field>
        <Field label="Remarkable Spot">
          <input className="input" value={f.spot} onChange={(e) => set('spot', e.target.value)} maxLength={200} />
        </Field>
        {Number(f.beds) !== room.beds && (
          <div className="field-hint">Per-Bed lines in this room will recalculate when you save.</div>
        )}
        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}

/* ---------- FR-05a AC-01: add from governed standard ---------- */

export function StandardDrawer({ open, room, department, lines, onClose, onAdd }: {
  open: boolean; room?: Room; department?: ProjectDepartment; lines: EquipmentLine[]; onClose: () => void
  onAdd: (ref: Reference) => Promise<void>
}) {
  const [refs, setRefs] = useState<{ deptId: string; list: Reference[] }>()
  const [err, setErr] = useState<string>()
  const [busyId, setBusyId] = useState<string>()
  const masterId = department?.departmentId

  useEffect(() => {
    if (!open || !masterId || refs?.deptId === masterId) return
    let alive = true
    listReferences(masterId)
      .then((list) => { if (alive) { setRefs({ deptId: masterId, list }); setErr(undefined) } })
      .catch((e) => { if (alive) setErr(errText(e)) })
    return () => { alive = false }
  }, [open, masterId, refs?.deptId])

  const list = refs?.deptId === masterId ? refs?.list : undefined
  const inRoom = new Set(lines.filter((l) => l.roomId === room?.id && !l.isRemoved && l.refId).map((l) => l.refId))
  const add = async (r: Reference) => {
    setBusyId(r.id); setErr(undefined)
    try { await onAdd(r) } catch (ex) { setErr(errText(ex)) } finally { setBusyId(undefined) }
  }

  return (
    <Drawer open={open} title="Add from Governed Standard" icon={<Boxes />} onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      <p className="page-sub" style={{ marginTop: 0 }}>
        Essential equipment standard for <b>{department?.departmentName ?? '—'}</b>. Quantities are calculated for {room?.roomMark} ({room?.beds ?? 0} beds).
      </p>
      {err && <div className="form-error" role="alert">{err}</div>}
      {!list && !err && <div className="dropdown-empty">Loading the standard…</div>}
      {list?.length === 0 && (
        <EmptyState icon={<Boxes />} title="No governed standard yet">
          No equipment is defined for {department?.departmentName} in Department Equipment Reference. Add a manual line, or define the standard first.
        </EmptyState>
      )}
      <div className="pick-list">
        {list?.map((r) => {
          const qty = standardQty(r.quantityBasis, r.standardQty, room?.beds ?? 0)
          const added = inRoom.has(r.id)
          return (
            <div className="pick-row" key={r.id}>
              <div style={{ minWidth: 0 }}>
                <div className="cell-name">{r.name}</div>
                <div className="cell-sub">
                  {r.standardQty} {label(QuantityBasis, r.quantityBasis) || 'Fixed'} → <b>{qty}</b> · {label(Essentiality, r.essentiality) || '—'}
                  {(r.brand || r.model) && ` · ${[r.brand, r.model].filter(Boolean).join(' ')}`}
                </div>
              </div>
              {added
                ? <StatusPill tone="ok"><Check size={12} /> Added</StatusPill>
                : <button className="btn" onClick={() => void add(r)} disabled={!!busyId}><Plus /> {busyId === r.id ? 'Adding…' : 'Add'}</button>}
            </div>
          )
        })}
      </div>
    </Drawer>
  )
}

/* ---------- FR-05a AC-02: manual line ---------- */

export function ManualLineDrawer({ open, room, line, onClose, onSave }: {
  open: boolean; room?: Room; line?: EquipmentLine; onClose: () => void; onSave: (i: ManualLineInput, mep?: Mep) => Promise<void>
}) {
  const blank = () => line ? {
    name: line.name, type: line.equipmentType?.toString() ?? '', basis: line.quantityBasis?.toString() ?? '',
    factor: String(line.factor), ess: line.essentiality?.toString() ?? '', brand: line.brand ?? '', model: line.model ?? '',
  } : { name: '', type: '', basis: '932100000', factor: '1', ess: '', brand: '', model: '' }
  const [f, setF] = useState(blank)
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const set = (k: keyof ReturnType<typeof blank>, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (busy) return; setF(blank()); setErr(undefined); onClose() }

  // A manual line has no asset, so its MEP belongs to the line itself.
  const lineId = line?.id
  const [mep, setMep] = useState<{ loaded: Mep; value: Mep; ready: boolean; error?: string }>(
    { loaded: EMPTY_MEP, value: EMPTY_MEP, ready: !lineId })
  useEffect(() => {
    if (!lineId) return
    let alive = true
    getMepRecord({ lineId })
      .then((r) => { if (alive) setMep({ loaded: r?.mep ?? EMPTY_MEP, value: r?.mep ?? EMPTY_MEP, ready: true }) })
      .catch((e) => { if (alive) setMep({ loaded: EMPTY_MEP, value: EMPTY_MEP, ready: false, error: errText(e) }) })
    return () => { alive = false }
  }, [lineId])
  const setM = (k: keyof Mep, v: string) => setMep((m) => ({
    ...m, value: { ...m.value, [k]: k === 'dataPoints' ? (v.trim() === '' ? undefined : Number(v)) : v },
  }))
  const mepChanged = mep.ready && JSON.stringify(mep.value) !== JSON.stringify(mep.loaded)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const factor = Number(f.factor)
    if (!f.name.trim()) { setErr('Enter the equipment name'); return }
    if (!(factor >= 0)) { setErr('Quantity must be 0 or more'); return }
    const dp = mep.value.dataPoints
    if (dp != null && !(Number.isInteger(dp) && dp >= 0)) { setErr('Data Points must be a whole number, 0 or more'); return }
    setBusy(true)
    try {
      await onSave({
        name: f.name, equipmentType: f.type ? Number(f.type) : undefined, quantityBasis: f.basis ? Number(f.basis) : undefined, factor,
        essentiality: f.ess ? Number(f.ess) : undefined, brand: f.brand, model: f.model,
      }, mepChanged ? mep.value : undefined)
      setF(blank())
    } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  const preview = standardQty(f.basis ? Number(f.basis) : undefined, Number(f.factor) || 0, room?.beds ?? 0)
  const basisSame = !!line && f.basis === (line.quantityBasis?.toString() ?? '') && Number(f.factor) === line.factor
  return (
    <Drawer open={open} title={line ? 'Edit Manual Line' : 'Add Manual Line'} icon={<PencilLine />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="manual-form" disabled={busy}>{busy ? 'Saving…' : 'Save Line'}</button>
    </>}>
      <form id="manual-form" className="form-grid" onSubmit={submit} noValidate>
        <p className="page-sub" style={{ margin: 0 }}>A manual line is not linked to the governed standard, so it has no Standardized Qty or variance.</p>
        <Field label="Equipment Name" required><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={200} autoFocus /></Field>
        <Field label="Equipment Type"><ChoiceSelect value={f.type} onChange={(v) => set('type', v)} map={EquipmentType} /></Field>
        <div className="form-row">
          <Field label="Quantity Basis"><ChoiceSelect value={f.basis} onChange={(v) => set('basis', v)} map={QuantityBasis} /></Field>
          <Field label="Quantity / Ratio" hint={basisSame
            ? `Required Qty stays ${line!.requiredQty}`
            : `Required Qty in ${room?.roomMark ?? 'this room'}: ${preview}`}>
            <input className="input" type="number" min={0} step="any" value={f.factor} onChange={(e) => set('factor', e.target.value)} />
          </Field>
        </div>
        <Field label="Essentiality"><ChoiceSelect value={f.ess} onChange={(v) => set('ess', v)} map={Essentiality} /></Field>

        <div className="form-section">
          <h3 className="section-title">MEP Requirements</h3>
          <p className="page-sub" style={{ margin: 0 }}>What the room must provide for this equipment. Leave all empty for none.</p>
        </div>
        {mep.error ? <div className="form-error" role="alert">{mep.error}</div>
          : !mep.ready ? <div className="readiness-note" style={{ padding: 0 }}>Loading MEP requirements…</div>
          : <MepFields value={mep.value} onChange={setM} />}

        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}

/* ---------- FR-06: specs & MEP ---------- */

export function SpecsDrawer({ line, onClose, onEdit, onDeactivate }: {
  line?: EquipmentLine; onClose: () => void; onEdit: (l: EquipmentLine) => void; onDeactivate: (l: EquipmentLine) => void
}) {
  const [state, setState] = useState<{ lineId: string; mep?: Mep; err?: string }>()
  const lineId = line?.id
  const equipmentId = line?.equipmentId

  useEffect(() => {
    if (!lineId) return
    let alive = true
    getMep({ id: lineId, equipmentId })
      .then((mep) => { if (alive) setState({ lineId, mep }) })
      .catch((e) => { if (alive) setState({ lineId, err: errText(e) }) })
    return () => { alive = false }
  }, [lineId, equipmentId])

  const ready = state?.lineId === lineId
  const mep = ready ? state?.mep : undefined
  const v = (s: string | number | undefined) => (s === undefined || s === '' ? '—' : String(s))

  return (
    <Drawer open={!!line} title={line ? `Specs & MEP — ${line.name}` : 'Specs & MEP'} icon={<Wrench />} onClose={onClose} footer={<>
      {line && !line.refId && !line.isRemoved && <>
        <button className="btn btn-danger-ghost" onClick={() => onDeactivate(line)} style={{ marginRight: 'auto' }}><Ban /> Deactivate Line</button>
        <button className="btn" onClick={() => onEdit(line)}><Pencil /> Edit Line</button>
      </>}
      <button className="btn" onClick={onClose}>Close</button>
    </>}>
      {line && (
        <>
          <h3 className="section-title">Specifications</h3>
          <dl className="detail-list">
            <Detail k="Equipment Type" v={label(EquipmentType, line.equipmentType) || '—'} />
            <Detail k="Essentiality" v={label(Essentiality, line.essentiality) || '—'} />
            <Detail k="Brand" v={v(line.brand)} />
            <Detail k="Model" v={v(line.model)} />
            <Detail k="Quantity Basis" v={`${line.factor} ${label(QuantityBasis, line.quantityBasis) || ''}`.trim()} />
            <Detail k="Source" v={line.refId ? 'Governed standard' : 'Manual line'} />
          </dl>
          {line.refId && (
            <p className="page-sub" style={{ margin: '8px 0 0' }}>
              These specifications come from the governed standard. Change them in Department Equipment Reference; in this room you can change Required Qty only.
            </p>
          )}
          <h3 className="section-title" style={{ marginTop: 20 }}>MEP Requirements</h3>
          {!ready && <div className="dropdown-empty">Loading…</div>}
          {ready && state?.err && <div className="form-error" role="alert">{state.err}</div>}
          {ready && !state?.err && !mep && <div className="readiness-note" style={{ padding: 0 }}>No mapped MEP record</div>}
          {mep && (
            <dl className="detail-list">
              <Detail k="Power Supply" v={v(mep.powerSupply)} />
              <Detail k="Power Consumption" v={v(mep.powerConsumption)} />
              <Detail k="Data Points" v={v(mep.dataPoints)} />
              <Detail k="Hot Water" v={v(mep.hotWater)} />
              <Detail k="Cold Water" v={v(mep.coldWater)} />
              <Detail k="Treatment Water" v={v(mep.treatmentWater)} />
              <Detail k="O2 Gas" v={v(mep.o2)} />
              <Detail k="Medical Air" v={v(mep.medicalAir)} />
              <Detail k="Scavenging" v={v(mep.scavenging)} />
              <Detail k="Drain" v={v(mep.drain)} />
              <div className="full"><Detail k="Notes" v={v(mep.notes)} /></div>
            </dl>
          )}
        </>
      )}
    </Drawer>
  )
}

function Detail({ k, v }: { k: string; v: string }) {
  return <div><dt>{k}</dt><dd>{v}</dd></div>
}
