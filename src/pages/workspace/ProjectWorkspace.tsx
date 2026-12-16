// Project Workspace: FR-04a (#84135), FR-04b (#84764), FR-05a (#84136), FR-05b (#84765), FR-06 (#84137).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Boxes, Building, DoorOpen, Eraser, Hospital, PencilLine, Plus, RotateCcw, Wrench } from 'lucide-react'
import { useProjects } from '../../data/projectStore'
import { EquipmentType, QuantityBasis, label } from '../../data/choices'
import {
  addDepartment, addLineFromReference, addManualLine, addRoom, clearRoom, deactivateManualLine, restoreLine, saveMep, saveRequiredQty, updateManualLine, updateRoom, variance,
} from '../../data/workspace'
import type { EquipmentLine, Room } from '../../data/types'
import { PRICE_STATUS } from '../../data/choices'
import { latestApproved, listPrices, money, type PriceRecord } from '../../data/prices'
import type { PageId } from '../../screens'
import { EmptyState, StatusPill } from '../../components/ui'
import { useConfirm, useToast } from '../../components/hooks'
import { DepartmentDrawer, ManualLineDrawer, RoomDrawer, SpecsDrawer, StandardDrawer } from './drawers'

type Sel = { kind: 'dept'; id: string } | { kind: 'room'; id: string }
type Panel = 'dept' | 'room-new' | 'room-edit' | 'standard' | 'manual' | 'manual-edit' | undefined

const fmtSigned = (n: number) => (n > 0 ? `+${n}` : String(n))
const fmtPct = (n?: number) => (n === undefined ? '—' : `${n > 0 ? '+' : ''}${Number.isInteger(n) ? n : n.toFixed(1)}%`)

export function ProjectWorkspace({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { project, tree, treeLoading, setTree, reloadTree } = useProjects()
  const [sel, setSel] = useState<Sel>()
  const [panel, setPanel] = useState<Panel>()
  const [panelKey, setPanelKey] = useState(0)
  const [specsLine, setSpecsLine] = useState<EquipmentLine>()
  const [editLine, setEditLine] = useState<EquipmentLine>()
  const [showRemoved, setShowRemoved] = useState(false)
  const [clearing, setClearing] = useState(false)
  // Lines ticked for Clear Room; tied to the room they were picked in.
  const [picked, setPicked] = useState<{ roomId?: string; ids: Set<string> }>({ ids: new Set() })
  const { toast, node: toastNode } = useToast()
  const { confirm, modal } = useConfirm()
  // Approved Price Master records drive Cost Impact (#84136 AC-04). Loaded once per visit.
  const [prices, setPrices] = useState<PriceRecord[]>([])
  useEffect(() => {
    let alive = true
    listPrices().then((p) => { if (alive) setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)) }).catch(() => undefined)
    return () => { alive = false }
  }, [])

  const depts = useMemo(() => [...tree.departments].sort((a, b) => a.departmentName.localeCompare(b.departmentName) || a.floor.localeCompare(b.floor)), [tree.departments])
  const roomsByDept = useMemo(() => {
    const m = new Map<string, Room[]>()
    for (const r of [...tree.rooms].sort((a, b) => a.roomMark.localeCompare(b.roomMark, undefined, { numeric: true }))) {
      m.set(r.projectDepartmentId, [...(m.get(r.projectDepartmentId) ?? []), r])
    }
    return m
  }, [tree.rooms])

  // Default selection: the first room, else the first department.
  const firstRoom = depts.flatMap((d) => roomsByDept.get(d.id) ?? [])[0]
  const effective: Sel | undefined =
    (sel && (sel.kind === 'room' ? tree.rooms.some((r) => r.id === sel.id) : tree.departments.some((d) => d.id === sel.id)) ? sel : undefined)
    ?? (firstRoom ? { kind: 'room', id: firstRoom.id } : depts[0] ? { kind: 'dept', id: depts[0].id } : undefined)
  const room = effective?.kind === 'room' ? tree.rooms.find((r) => r.id === effective.id) : undefined
  const dept = room ? tree.departments.find((d) => d.id === room.projectDepartmentId) : effective?.kind === 'dept' ? tree.departments.find((d) => d.id === effective.id) : undefined

  const open = (p: Panel) => { setPanel(p); setPanelKey((k) => k + 1) }
  const close = () => setPanel(undefined)

  if (!project) {
    return (
      <div className="page">
        <h1 className="page-title">Project Workspace</h1>
        <section className="table-card">
          <EmptyState icon={<Hospital />} title="No project selected" action={<button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}>
            Create or select a project to build its departments, rooms and equipment.
          </EmptyState>
        </section>
      </div>
    )
  }

  /* ---------- actions ---------- */

  const onAddDept = async (master: { id: string; name: string }, floor: string) => {
    const d = await addDepartment(project.id, master, floor)
    setTree((t) => ({ ...t, departments: [...t.departments, d] }))
    setSel({ kind: 'dept', id: d.id })
    close()
    toast('Department added')
  }

  const onSaveRoom = async (input: { roomMark: string; remarkableSpot: string; beds: number }) => {
    if (!room) return
    const res = await updateRoom(room, input, tree.lines)
    const changed = new Map(res.lines.map((l) => [l.id, l]))
    setTree((t) => ({ ...t, rooms: t.rooms.map((r) => (r.id === room.id ? res.room : r)), lines: t.lines.map((l) => changed.get(l.id) ?? l) }))
    close()
    toast(res.lines.length ? `Room saved · ${res.lines.length} Per-Bed line${res.lines.length === 1 ? '' : 's'} recalculated` : 'Room saved')
  }

  // Add mode creates one room per row; each lands in the tree as soon as it is saved.
  const onAddRoom = async (input: { roomMark: string; remarkableSpot: string; beds: number }) => {
    if (!dept) throw new Error('Select a department first')
    const r = await addRoom(dept.id, input)
    setTree((t) => ({ ...t, rooms: [...t.rooms, r] }))
    return r
  }
  const onRoomsAdded = (created: Room[]) => {
    if (created.length === 1) setSel({ kind: 'room', id: created[0].id })
    close()
    toast(created.length === 1 ? 'Room added' : `${created.length} rooms added`)
  }

  const pickedIds = picked.roomId === room?.id ? picked.ids : new Set<string>()
  const togglePick = (ids: string[], on: boolean) => {
    const next = new Set(pickedIds)
    for (const id of ids) { if (on) next.add(id); else next.delete(id) }
    setPicked({ roomId: room?.id, ids: next })
  }

  const onClearRoom = async () => {
    if (!room) return
    const targets = tree.lines.filter((l) => l.roomId === room.id && !l.isRemoved && pickedIds.has(l.id))
    if (!targets.length) { toast('Tick the equipment lines to clear'); return }
    const all = targets.length === tree.lines.filter((l) => l.roomId === room.id && !l.isRemoved).length
    const ok = await confirm({
      title: all ? `Clear all equipment in ${room.roomMark}?` : `Clear ${targets.length} line${targets.length === 1 ? '' : 's'} in ${room.roomMark}?`,
      message: `${targets.map((l) => l.name).join(', ')} will be removed from the active plan, budget and reports. Nothing is deleted: Standardized Qty is kept for variance reporting, and you can restore any line.`,
      confirmLabel: all ? 'Clear Room' : 'Clear Selected', danger: true,
    })
    if (!ok) return
    setClearing(true)
    const markRemoved = (id: string) => setTree((t) => ({ ...t, lines: t.lines.map((l) => (l.id === id ? { ...l, isRemoved: true } : l)) }))
    try {
      await clearRoom(targets, markRemoved)
      setPicked({ ids: new Set() })
      toast(all ? 'Room cleared' : `${targets.length} line${targets.length === 1 ? '' : 's'} cleared`)
    } catch (e) {
      toast((e as Error).message); reloadTree()
    } finally { setClearing(false) }
  }

  const onDeactivateLine = async (l: EquipmentLine) => {
    const ok = await confirm({
      title: `Deactivate ${l.name}?`,
      message: 'This manual line leaves the active plan, budget and reports. It is not deleted: you can restore it from the removed lines of this room.',
      confirmLabel: 'Deactivate Line', danger: true,
    })
    if (!ok) return
    try {
      await deactivateManualLine(l)
      setTree((t) => ({ ...t, lines: t.lines.map((x) => (x.id === l.id ? { ...x, isRemoved: true } : x)) }))
      setSpecsLine(undefined)
      toast(`${l.name} deactivated`)
    } catch (e) { toast((e as Error).message) }
  }

  const onRestore = async (l: EquipmentLine) => {
    try {
      await restoreLine(l.id)
      setTree((t) => ({ ...t, lines: t.lines.map((x) => (x.id === l.id ? { ...x, isRemoved: false } : x)) }))
      toast(`${l.name} restored`)
    } catch (e) { toast((e as Error).message) }
  }

  /* ---------- render ---------- */

  const roomLines = room ? tree.lines.filter((l) => l.roomId === room.id) : []
  const active = roomLines.filter((l) => !l.isRemoved)
  const removed = roomLines.filter((l) => l.isRemoved)
  const pickedCount = active.filter((l) => pickedIds.has(l.id)).length
  const allPicked = active.length > 0 && pickedCount === active.length

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Project Workspace</h1>
          <p className="page-sub">{project.name} · {tree.departments.length} departments · {tree.rooms.length} rooms · {tree.lines.filter((l) => !l.isRemoved).length} equipment lines</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => open('dept')}><Plus /> Add Department</button>
        </div>
      </div>

      <div className="ws">
        {/* Structure tree */}
        <aside className="table-card ws-tree" aria-label="Project structure">
          <div className="ws-tree-head">Structure</div>
          {treeLoading && !depts.length && <div className="dropdown-empty">Loading…</div>}
          {!treeLoading && !depts.length && (
            <EmptyState icon={<Building />} title="No departments yet" action={<button className="btn" onClick={() => open('dept')}><Plus /> Add Department</button>} />
          )}
          {depts.map((d) => {
            const rooms = roomsByDept.get(d.id) ?? []
            return (
              <div className="ws-dept" key={d.id}>
                <button className={`ws-node dept${effective?.kind === 'dept' && effective.id === d.id ? ' on' : ''}`} onClick={() => setSel({ kind: 'dept', id: d.id })}>
                  <Building />
                  <span className="ws-node-text">{d.departmentName}<span className="sub">{d.floor || 'No floor'} · {rooms.length} room{rooms.length === 1 ? '' : 's'}</span></span>
                </button>
                {rooms.map((r) => (
                  <button key={r.id} className={`ws-node room${effective?.kind === 'room' && effective.id === r.id ? ' on' : ''}`} onClick={() => setSel({ kind: 'room', id: r.id })}>
                    <DoorOpen />
                    <span className="ws-node-text">{r.roomMark}<span className="sub">{r.beds} bed{r.beds === 1 ? '' : 's'}</span></span>
                  </button>
                ))}
                <button className="ws-add" onClick={() => { setSel({ kind: 'dept', id: d.id }); open('room-new') }}><Plus /> Add room</button>
              </div>
            )
          })}
        </aside>

        {/* Detail */}
        <div className="ws-detail">
          {effective?.kind === 'dept' && dept && (
            <section className="table-card">
              <div className="card-head">
                <span className="kpi-icon tint-accent"><Building /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>{dept.departmentName}</h2>
                  <div className="page-sub">{dept.floor || 'No floor'}</div>
                </div>
                <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={() => open('room-new')}><Plus /> Add Room</button>
              </div>
              {(roomsByDept.get(dept.id) ?? []).length === 0 ? (
                <EmptyState icon={<DoorOpen />} title="No rooms yet">Add rooms with their bed count. Per-Bed equipment quantities follow the bed count.</EmptyState>
              ) : (
                <div className="table-scroll">
                  <table className="data">
                    <thead><tr><th>Room Mark</th><th className="r">Beds</th><th>Remarkable Spot</th><th className="r">Equipment Lines</th></tr></thead>
                    <tbody>
                      {(roomsByDept.get(dept.id) ?? []).map((r) => (
                        <tr key={r.id} onClick={() => setSel({ kind: 'room', id: r.id })}>
                          <td className="cell-name">{r.roomMark}</td>
                          <td className="r">{r.beds}</td>
                          <td>{r.remarkableSpot || '—'}</td>
                          <td className="r">{tree.lines.filter((l) => l.roomId === r.id && !l.isRemoved).length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {room && dept && (
            <section className="table-card">
              <div className="card-head">
                <span className="kpi-icon tint-accent"><DoorOpen /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>{room.roomMark}</h2>
                  <div className="page-sub">{dept.departmentName}{dept.floor ? ` · ${dept.floor}` : ''} · {room.beds} bed{room.beds === 1 ? '' : 's'}{room.remarkableSpot ? ` · ${room.remarkableSpot}` : ''}</div>
                </div>
                <div className="card-actions">
                  <button className="btn btn-ghost" onClick={() => open('room-edit')}><PencilLine /> Edit Room</button>
                  <button className="btn" onClick={() => open('standard')}><Boxes /> Add from Standard</button>
                  <button className="btn" onClick={() => open('manual')}><Plus /> Add Manual Line</button>
                  <button className="btn" onClick={() => void onClearRoom()} disabled={clearing || !pickedCount}
                    title={pickedCount ? undefined : 'Tick the equipment lines to clear'}>
                    <Eraser /> {clearing ? 'Clearing…' : !pickedCount ? 'Clear Room' : allPicked ? `Clear Room (all ${pickedCount})` : `Clear Selected (${pickedCount})`}
                  </button>
                </div>
              </div>

              {active.length === 0 ? (
                <EmptyState icon={<Boxes />} title="No equipment planned">Add equipment from the governed standard for {dept.departmentName}, or add a manual line.</EmptyState>
              ) : (
                <div className="table-scroll">
                  <table className="data static">
                    <thead>
                      <tr>
                        <th className="pick-col">
                          <input type="checkbox" className="pick" checked={allPicked} aria-label="Select all equipment lines"
                            ref={(el) => { if (el) el.indeterminate = pickedCount > 0 && !allPicked }}
                            onChange={(e) => togglePick(active.map((l) => l.id), e.target.checked)} disabled={clearing} />
                        </th>
                        <th>Equipment</th><th>Basis</th><th className="r">Standardized Qty</th><th className="r">Required Qty</th>
                        <th className="r">Variance</th><th className="r">Variance %</th><th className="r">Cost Impact</th><th />
                      </tr>
                    </thead>
                    <tbody>
                      {active.map((l) => (
                        <LineRow key={l.id} line={l} price={latestApproved(prices, l.refId, project.priceLockDate)} onSpecs={() => setSpecsLine(l)} onError={(m) => { toast(m); reloadTree() }}
                          picked={pickedIds.has(l.id)} onPick={(on) => togglePick([l.id], on)} pickDisabled={clearing} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {removed.length > 0 && (
                <div className="removed-block">
                  <button className="btn btn-ghost" onClick={() => setShowRemoved((s) => !s)}>
                    {showRemoved ? 'Hide' : 'Show'} {removed.length} removed line{removed.length === 1 ? '' : 's'}
                  </button>
                  {showRemoved && (
                    <table className="data static removed">
                      <tbody>
                        {removed.map((l) => (
                          <tr key={l.id}>
                            <td className="cell-name">{l.name}{!l.refId && <> <StatusPill tone="info">Manual</StatusPill></>}</td>
                            <td className="r">{l.refId ? `Standardized Qty ${l.standardizedQty}` : `Required Qty ${l.requiredQty}`}</td>
                            <td className="r"><button className="btn btn-ghost" onClick={() => void onRestore(l)}><RotateCcw /> Restore</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      <DepartmentDrawer key={`d${panelKey}`} open={panel === 'dept'} existing={tree.departments} onClose={close} onSave={onAddDept} />
      <RoomDrawer
        key={`r${panelKey}`} open={panel === 'room-new' || panel === 'room-edit'}
        room={panel === 'room-edit' ? room : undefined} department={dept} existingRooms={tree.rooms} onClose={close}
        onSave={onSaveRoom} onAdd={onAddRoom} onAddDone={onRoomsAdded}
      />
      <StandardDrawer key={`s${panelKey}`}
        open={panel === 'standard'} room={room} department={dept} lines={tree.lines} onClose={close}
        onAdd={async (ref) => {
          if (!room) return
          // A line cleared earlier keeps its baseline: restore it rather than adding a duplicate.
          const cleared = tree.lines.find((l) => l.roomId === room.id && l.refId === ref.id && l.isRemoved)
          if (cleared) {
            await restoreLine(cleared.id)
            setTree((t) => ({ ...t, lines: t.lines.map((x) => (x.id === cleared.id ? { ...x, isRemoved: false } : x)) }))
            toast(`${ref.name} restored`)
            return
          }
          const l = await addLineFromReference(room, ref)
          setTree((t) => ({ ...t, lines: [...t.lines, l] }))
          toast(`${ref.name} added`)
        }}
      />
      <ManualLineDrawer
        key={`m${panelKey}`} open={panel === 'manual' || panel === 'manual-edit'} room={room}
        line={panel === 'manual-edit' ? editLine : undefined} onClose={close}
        onSave={async (i, mep) => {
          if (!room) return
          // The line is saved first; if MEP then fails, keep the line, close the form (so Save can't
          // add it twice) and say so.
          const withMep = async (lineId: string, name: string): Promise<string | undefined> => {
            if (!mep) return
            try { await saveMep({ lineId }, name, mep) } catch (e) {
              return `${name} saved, but MEP requirements were not: ${(e as Error).message}`
            }
          }
          if (panel === 'manual-edit' && editLine) {
            const u = await updateManualLine(editLine, room, i)
            setTree((t) => ({ ...t, lines: t.lines.map((x) => (x.id === u.id ? u : x)) }))
            const mepErr = await withMep(u.id, u.name)
            close()
            toast(mepErr ?? `${u.name} saved`)
            return
          }
          const l = await addManualLine(room, i)
          setTree((t) => ({ ...t, lines: [...t.lines, l] }))
          const mepErr = await withMep(l.id, l.name)
          close()
          toast(mepErr ?? `${l.name} added`)
        }}
      />
      <SpecsDrawer line={specsLine} onClose={() => setSpecsLine(undefined)}
        onEdit={(l) => { setSpecsLine(undefined); setEditLine(l); open('manual-edit') }}
        onDeactivate={(l) => void onDeactivateLine(l)} />
      {modal}
      {toastNode}
    </div>
  )
}

/** One planned line. Required Qty edits recalculate variance immediately and save shortly after. */
function LineRow({ line, price, onSpecs, onError, picked, onPick, pickDisabled }: {
  line: EquipmentLine; price?: PriceRecord; onSpecs: () => void; onError: (msg: string) => void
  picked: boolean; onPick: (on: boolean) => void; pickDisabled: boolean
}) {
  const { setTree } = useProjects()
  const [draft, setDraft] = useState(String(line.requiredQty))
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pending = useRef<number | undefined>(undefined)

  const flush = async () => {
    clearTimeout(timer.current)
    const qty = pending.current
    if (qty === undefined) return
    pending.current = undefined
    setSaving(true)
    try { await saveRequiredQty(line.id, qty) } catch (e) { onError((e as Error).message) } finally { setSaving(false) }
  }

  const change = (v: string) => {
    setDraft(v)
    const n = Number(v)
    if (v.trim() === '' || !Number.isInteger(n) || n < 0) return
    // AC-05: live recalculation, no save step.
    setTree((t) => ({ ...t, lines: t.lines.map((l) => (l.id === line.id ? { ...l, requiredQty: n } : l)) }))
    pending.current = n
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 700)
  }

  // While not editing, show the stored value (it can change from a bed-count recalculation).
  const shown = editing ? draft : String(line.requiredQty)
  const invalid = shown.trim() === '' || !Number.isInteger(Number(shown)) || Number(shown) < 0
  const vr = variance(line)
  const tone = !vr ? '' : vr.qty > 0 ? ' up' : vr.qty < 0 ? ' down' : ''

  return (
    <tr className={picked ? 'picked' : undefined}>
      <td className="pick-col">
        <input type="checkbox" className="pick" checked={picked} onChange={(e) => onPick(e.target.checked)} disabled={pickDisabled}
          aria-label={`Select ${line.name}`} />
      </td>
      <td>
        <div className="cell-name">{line.name}</div>
        <div className="cell-sub">
          {line.refId ? 'Governed standard' : <StatusPill tone="info">Manual</StatusPill>}
          {line.equipmentType != null && ` · ${label(EquipmentType, line.equipmentType)}`}
          {(line.brand || line.model) && ` · ${[line.brand, line.model].filter(Boolean).join(' ')}`}
        </div>
      </td>
      <td className="nowrap">{line.factor} {label(QuantityBasis, line.quantityBasis) || 'Fixed'}</td>
      <td className="r">{line.refId ? line.standardizedQty : '—'}</td>
      <td className="r">
        <input
          className={`input qty-input${invalid ? ' invalid' : ''}`} type="number" min={0} step={1} value={shown}
          onFocus={() => { setDraft(String(line.requiredQty)); setEditing(true) }}
          onChange={(e) => change(e.target.value)} onBlur={() => { setEditing(false); void flush() }}
          aria-label={`Required Qty for ${line.name}`}
        />
        {saving && <div className="cell-sub">Saving…</div>}
      </td>
      <td className={`r variance${tone}`}>{vr ? fmtSigned(vr.qty) : '—'}</td>
      <td className={`r variance${tone}`}>{vr ? fmtPct(vr.pct) : '—'}</td>
      <td className="r nowrap">
        {price
          ? <span title={`${line.requiredQty} × ${money(price.landed, price.currency)} (latest approved, ${price.priceDate})`}>{money(line.requiredQty * price.landed, price.currency)}</span>
          : <span className="cell-sub">{line.refId ? 'No approved price' : 'Manual line — no reference price'}</span>}
      </td>
      <td className="r"><button className="btn btn-ghost" onClick={onSpecs} title="View Specs & MEP"><Wrench /> Specs &amp; MEP</button></td>
    </tr>
  )
}
