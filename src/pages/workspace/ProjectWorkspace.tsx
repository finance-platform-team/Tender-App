// Project Workspace: FR-04a (#84135), FR-04b (#84764), FR-05a (#84136), FR-05b (#84765), FR-06 (#84137).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Boxes, Building, ChevronDown, DoorOpen, Eraser, Hospital, PencilLine, Plus, RotateCcw, Wrench } from 'lucide-react'
import { useProjects } from '../../data/projectStore'
import { EquipmentType, QuantityBasis, label } from '../../data/choices'
import {
  addDepartment, addLineFromReference, addManualLine, addRoom, clearRoom, deactivateManualLine, restoreLine, saveMep, saveRequiredQty, updateManualLine, updateRoom, listInactive, setDepartmentActive, setRoomActive,
} from '../../data/workspace'
import { deptTitle, type EquipmentLine, type ProjectDepartment, type Room } from '../../data/types'
import { copyDepartment } from '../../data/writes'
import type { PageId } from '../../screens'
import { EmptyState, StatusPill } from '../../components/ui'
import { useConfirm, useToast } from '../../components/hooks'
import { compareFloors, floorKey } from '../../data/floors'
import { DepartmentDrawer, ManualLineDrawer, RoomDrawer, SpecsDrawer, StandardDrawer } from './drawers'

type Sel = { kind: 'dept'; id: string } | { kind: 'room'; id: string }
type Panel = 'dept' | 'room-new' | 'room-edit' | 'standard' | 'manual' | 'manual-edit' | undefined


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
  // Deactivated departments and rooms: hidden from every screen, listed here so they can be restored.
  const [inactive, setInactive] = useState<{ projectId: string; departments: ProjectDepartment[]; rooms: Room[] }>()
  const [showInactive, setShowInactive] = useState(false)
  const [busyId, setBusyId] = useState<string>()
  const projectId = project?.id
  const activeRoomCount = tree.rooms.length
  const activeDeptKey = tree.departments.map((d) => d.id).join(',')
  useEffect(() => {
    if (!projectId || treeLoading) return
    let alive = true
    listInactive(projectId, activeDeptKey ? activeDeptKey.split(',') : [])
      .then((r) => { if (alive) setInactive({ projectId, ...r }) })
      .catch(() => undefined)
    return () => { alive = false }
    // The room count too: a room deactivated just now must be there to restore.
  }, [projectId, activeDeptKey, activeRoomCount, treeLoading])
  const inactiveNow = inactive?.projectId === projectId ? inactive : undefined
  const inactiveCount = (inactiveNow?.departments.length ?? 0) + (inactiveNow?.rooms.length ?? 0)

  const depts = useMemo(() => [...tree.departments].sort((a, b) => deptTitle(a).localeCompare(deptTitle(b)) || compareFloors(a.floor, b.floor)), [tree.departments])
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

  const onAddDept = async (master: { id: string; name: string }, floor: string, label: string) => {
    const d = await addDepartment(project.id, master, floor, label)
    setTree((t) => ({ ...t, departments: [...t.departments, d] }))
    setSel({ kind: 'dept', id: d.id })
    close()
    toast('Department added')
  }

  const onCopyDept = async (src: { department: ProjectDepartment; rooms: Room[]; lines: EquipmentLine[] }, label: string, progress: (done: number, total: number) => void) => {
    const res = await copyDepartment(project.id, src, label, progress)
    setTree((t) => ({ ...t, departments: [...t.departments, res.department], rooms: [...t.rooms, ...res.rooms], lines: [...t.lines, ...res.lines] }))
    setSel(res.rooms[0] ? { kind: 'room', id: res.rooms[0].id } : { kind: 'dept', id: res.department.id })
    close()
    toast(`${deptTitle(res.department)} copied · ${res.rooms.length} room${res.rooms.length === 1 ? '' : 's'} · ${res.lines.length} line${res.lines.length === 1 ? '' : 's'}`)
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

  const onDeactivateDept = async (d: ProjectDepartment) => {
    const rooms = tree.rooms.filter((r) => r.projectDepartmentId === d.id)
    const roomIds = new Set(rooms.map((r) => r.id))
    const lineCount = tree.lines.filter((l) => roomIds.has(l.roomId) && !l.isRemoved).length
    const ok = await confirm({
      title: `Deactivate ${deptTitle(d)}?`,
      message: `${deptTitle(d)}, its ${rooms.length} room${rooms.length === 1 ? '' : 's'} and ${lineCount} equipment line${lineCount === 1 ? '' : 's'} will be left out of the plan, Budget, Dashboard, Offers and Reports. Nothing is deleted: restore it any time from "Inactive" under the structure.`,
      confirmLabel: 'Deactivate Department', danger: true,
    })
    if (!ok) return
    setBusyId(d.id)
    try {
      await setDepartmentActive(d.id, false)
      setTree((t) => ({ ...t, departments: t.departments.filter((x) => x.id !== d.id), rooms: t.rooms.filter((r) => r.projectDepartmentId !== d.id), lines: t.lines.filter((l) => !roomIds.has(l.roomId)) }))
      toast(`${deptTitle(d)} deactivated`)
    } catch (e) { toast((e as Error).message) } finally { setBusyId(undefined) }
  }

  const onDeactivateRoom = async (r: Room) => {
    const lineCount = tree.lines.filter((l) => l.roomId === r.id && !l.isRemoved).length
    const ok = await confirm({
      title: `Deactivate room ${r.roomMark}?`,
      message: `${r.roomMark} and its ${lineCount} equipment line${lineCount === 1 ? '' : 's'} will be left out of the plan, Budget, Dashboard, Offers and Reports. Nothing is deleted: restore it any time from "Inactive" under the structure.`,
      confirmLabel: 'Deactivate Room', danger: true,
    })
    if (!ok) return
    setBusyId(r.id)
    try {
      await setRoomActive(r.id, false)
      setTree((t) => ({ ...t, rooms: t.rooms.filter((x) => x.id !== r.id), lines: t.lines.filter((l) => l.roomId !== r.id) }))
      toast(`Room ${r.roomMark} deactivated`)
    } catch (e) { toast((e as Error).message) } finally { setBusyId(undefined) }
  }

  const onRestoreItem = async (kind: 'dept' | 'room', id: string, name: string) => {
    // Its place may have been taken while it was inactive.
    const key = (s: string) => s.trim().toLowerCase()
    const r = kind === 'room' ? inactiveNow?.rooms.find((x) => x.id === id) : undefined
    const d = kind === 'dept' ? inactiveNow?.departments.find((x) => x.id === id) : undefined
    const taken = r ? tree.rooms.some((x) => x.projectDepartmentId === r.projectDepartmentId && key(x.roomMark) === key(r.roomMark))
      : !!d && tree.departments.some((x) => x.departmentId === d.departmentId && floorKey(x.floor) === floorKey(d.floor) && key(x.label) === key(d.label))
    if (taken) { toast(`${name} already exists. Rename or deactivate the active one first.`); return }
    setBusyId(id)
    try {
      await (kind === 'dept' ? setDepartmentActive(id, true) : setRoomActive(id, true))
      await reloadTree()
      toast(`${name} restored`)
    } catch (e) { toast((e as Error).message) } finally { setBusyId(undefined) }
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
                  <span className="ws-node-text">{deptTitle(d)}<span className="sub">{d.floor || 'No floor'} · {rooms.length} room{rooms.length === 1 ? '' : 's'}</span></span>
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
          {inactiveCount > 0 && (
            <div className="ws-inactive">
              <button className="ws-inactive-toggle" onClick={() => setShowInactive((s) => !s)} aria-expanded={showInactive}>
                <Archive /> Inactive ({inactiveCount}) <ChevronDown className={showInactive ? 'up' : ''} />
              </button>
              {showInactive && (
                <ul>
                  {inactiveNow?.departments.map((d) => (
                    <li key={d.id}>
                      <Building /><span className="ws-node-text">{deptTitle(d)}<span className="sub">Department{d.floor ? ` · ${d.floor}` : ''}</span></span>
                      <button className="btn btn-ghost" onClick={() => void onRestoreItem('dept', d.id, deptTitle(d))} disabled={busyId === d.id}><RotateCcw /> Restore</button>
                    </li>
                  ))}
                  {inactiveNow?.rooms.map((r) => {
                    const d = tree.departments.find((x) => x.id === r.projectDepartmentId)
                    return (
                      <li key={r.id}>
                        <DoorOpen /><span className="ws-node-text">{r.roomMark}<span className="sub">Room{d ? ` · ${deptTitle(d)}` : ''}</span></span>
                        <button className="btn btn-ghost" onClick={() => void onRestoreItem('room', r.id, `Room ${r.roomMark}`)} disabled={busyId === r.id}><RotateCcw /> Restore</button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </aside>

        {/* Detail */}
        <div className="ws-detail">
          {effective?.kind === 'dept' && dept && (
            <section className="table-card">
              <div className="card-head">
                <span className="kpi-icon tint-accent"><Building /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>{deptTitle(dept)}</h2>
                  <div className="page-sub">{dept.floor || 'No floor'}</div>
                </div>
                <div className="card-actions">
                  <button className="btn btn-danger-ghost" onClick={() => void onDeactivateDept(dept)} disabled={busyId === dept.id}><Archive /> Deactivate</button>
                  <button className="btn btn-primary" onClick={() => open('room-new')}><Plus /> Add Room</button>
                </div>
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
                  <div className="page-sub">{deptTitle(dept)}{dept.floor ? ` · ${dept.floor}` : ''} · {room.beds} bed{room.beds === 1 ? '' : 's'}{room.remarkableSpot ? ` · ${room.remarkableSpot}` : ''}</div>
                </div>
                <div className="card-actions">
                  <button className="btn btn-ghost" onClick={() => open('room-edit')}><PencilLine /> Edit Room</button>
                  <button className="btn btn-danger-ghost" onClick={() => void onDeactivateRoom(room)} disabled={busyId === room.id} title="Leave this room out of the plan without deleting it"><Archive /> Deactivate</button>
                  <button className="btn" onClick={() => open('standard')}><Boxes /> Add from Standard</button>
                  <button className="btn" onClick={() => open('manual')}><Plus /> Add Manual Line</button>
                  <button className="btn" onClick={() => void onClearRoom()} disabled={clearing || !pickedCount}
                    title={pickedCount ? undefined : 'Tick the equipment lines to clear'}>
                    <Eraser /> {clearing ? 'Clearing…' : !pickedCount ? 'Clear Room' : allPicked ? `Clear Room (all ${pickedCount})` : `Clear Selected (${pickedCount})`}
                  </button>
                </div>
              </div>

              {active.length === 0 ? (
                <EmptyState icon={<Boxes />} title="No equipment planned">Add equipment from the governed standard for {deptTitle(dept)}, or add a manual line.</EmptyState>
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
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {active.map((l) => (
                        <LineRow key={l.id} line={l} onSpecs={() => setSpecsLine(l)} onError={(m) => { toast(m); reloadTree() }}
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

      <DepartmentDrawer key={`d${panelKey}`} open={panel === 'dept'} existing={tree.departments} onClose={close} onSave={onAddDept} onCopy={onCopyDept} />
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

/** Far above any real quantity: stops a slipped key from filling the plan with billions. */
const MAX_QTY = 100000

/** One planned line. Required Qty edits update the plan immediately and save shortly after. */
function LineRow({ line, onSpecs, onError, picked, onPick, pickDisabled }: {
  line: EquipmentLine; onSpecs: () => void; onError: (msg: string) => void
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
    if (v.trim() === '' || !Number.isInteger(n) || n < 0 || n > MAX_QTY) return
    // AC-05: live recalculation, no save step.
    setTree((t) => ({ ...t, lines: t.lines.map((l) => (l.id === line.id ? { ...l, requiredQty: n } : l)) }))
    pending.current = n
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 700)
  }

  // While not editing, show the stored value (it can change from a bed-count recalculation).
  const shown = editing ? draft : String(line.requiredQty)
  const invalid = shown.trim() === '' || !Number.isInteger(Number(shown)) || Number(shown) < 0 || Number(shown) > MAX_QTY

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
          className={`input qty-input${invalid ? ' invalid' : ''}`} type="number" min={0} max={MAX_QTY} step={1} value={shown} title={invalid ? `Whole number from 0 to ${MAX_QTY.toLocaleString('en-US')}; not saved` : undefined}
          onFocus={() => { setDraft(String(line.requiredQty)); setEditing(true) }}
          onChange={(e) => change(e.target.value)} onBlur={() => { setEditing(false); void flush() }}
          aria-label={`Required Qty for ${line.name}`}
        />
        {saving && <div className="cell-sub">Saving…</div>}
      </td>
      <td className="r"><button className="btn btn-ghost" onClick={onSpecs} title="View Specs & MEP"><Wrench /> Specs &amp; MEP</button></td>
    </tr>
  )
}
