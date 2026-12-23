// Project Workspace data: departments (FR-04a), rooms (FR-04b), equipment lines
// (FR-05a/b) and specs & MEP (FR-06).
import {
  Tnd_deptequiprefsService, Tnd_mepsService, Tnd_projectdepartmentsService, Tnd_roomequipmentlinesService, Tnd_roomsService,
} from '../generated'
import { BASIS, toChoice } from './choices'
import { bind, getAllRows, unwrap } from './repo'
import type { EquipmentLine, ProjectDepartment, Room } from './types'

type Row = Record<string, unknown>
const str = (r: Row, k: string) => (r[k] == null ? '' : String(r[k]))
const lookup = (r: Row, k: string) => (r[`_${k}_value`] as string | undefined) || undefined
const asRec = <T,>(rec: Row) => rec as unknown as T

const ES = {
  projects: 'tnd_boqprojects', projectDepartments: 'tnd_projectdepartments', rooms: 'tnd_rooms',
  departments: 'cr603_chklst_departmentses', references: 'tnd_deptequiprefs', assets: 'cr603_assetses', lines: 'tnd_roomequipmentlines',
} as const

export const MAX_BEDS = 300
/** Far above any real quantity: stops a slipped key from filling the plan with billions. */
export const MAX_QTY = 100000

/* ---------- Quantity rules ---------- */

/** Standardized quantity for a line in a room: Per Bed = factor × beds; Fixed / Per Room = factor. */
export function standardQty(basis: number | undefined, factor: number, beds: number): number {
  return basis === BASIS.PerBed ? Math.round(factor * beds) : Math.round(factor)
}

/** Variance against the governed standard; manual lines (no reference) have none. */
export function variance(l: Pick<EquipmentLine, 'refId' | 'standardizedQty' | 'requiredQty'>) {
  if (!l.refId) return undefined
  const qty = l.requiredQty - l.standardizedQty
  const pct = l.standardizedQty ? (qty / l.standardizedQty) * 100 : undefined
  return { qty, pct }
}

/* ---------- Governed reference & MEP (read) ---------- */

export interface Reference {
  id: string
  refCode: string
  departmentId: string
  name: string
  equipmentId?: string // Asset master; only on equipment added before Equipment Specs became the master list
  specId?: string // Equipment Specs, the master list of equipment
  quantityBasis?: number
  standardQty: number
  essentiality?: number
  brand: string
  model: string
}

export function toReference(r: Row): Reference {
  return {
    id: str(r, 'tnd_deptequiprefid'),
    refCode: str(r, 'tnd_refequipid'),
    departmentId: lookup(r, 'tnd_department') ?? '',
    name: str(r, 'tnd_name') || str(r, 'tnd_equipmentname'),
    equipmentId: lookup(r, 'tnd_equipment'),
    specId: lookup(r, 'tnd_equipmentspec'),
    quantityBasis: toChoice(r.tnd_quantitybasis),
    standardQty: r.tnd_standardqty == null ? 1 : Number(r.tnd_standardqty),
    essentiality: toChoice(r.tnd_essentiality),
    brand: str(r, 'tnd_brand'),
    model: str(r, 'tnd_model'),
  }
}

/** The specification of an equipment line: its own, else the one set on its reference equipment. */
export async function getLineSpecId(line: { specId?: string; refId?: string }): Promise<string | undefined> {
  if (line.specId || !line.refId) return line.specId
  return toReference(unwrap(await Tnd_deptequiprefsService.get(line.refId), 'Load reference equipment') as unknown as Row).specId
}

/** Governed standard for one master department (shared across projects, SRS §6.1 correction). */
export async function listReferences(departmentMasterId: string): Promise<Reference[]> {
  const rows = unwrap(await getAllRows(Tnd_deptequiprefsService, {
    filter: `_tnd_department_value eq ${departmentMasterId} and statecode eq 0`, orderBy: ['tnd_name asc'],
  }), 'Load department equipment reference')
  return rows.map((x) => toReference(x as unknown as Row))
}

export interface Mep {
  powerSupply: string; powerConsumption: string; dataPoints?: number
  hotWater: string; coldWater: string; treatmentWater: string; o2: string; medicalAir: string; scavenging: string; drain: string
  notes: string
}

function toMep(r: Row): Mep {
  return {
    powerSupply: str(r, 'tnd_powersupply'), powerConsumption: str(r, 'tnd_consumption'),
    dataPoints: r.tnd_datapoints == null ? undefined : Number(r.tnd_datapoints),
    hotWater: str(r, 'tnd_hotwater'), coldWater: str(r, 'tnd_coldwater'), treatmentWater: str(r, 'tnd_treatmentwater'),
    o2: str(r, 'tnd_o2'), medicalAir: str(r, 'tnd_medicalair'), scavenging: str(r, 'tnd_scavenging'), drain: str(r, 'tnd_drain'),
    notes: str(r, 'tnd_notes'),
  }
}

export const EMPTY_MEP: Mep = {
  powerSupply: '', powerConsumption: '', dataPoints: undefined, hotWater: '', coldWater: '', treatmentWater: '',
  o2: '', medicalAir: '', scavenging: '', drain: '', notes: '',
}

/** What stops these requirements from being saved, if anything. */
export function mepError(m: Mep): string | undefined {
  if (m.dataPoints != null && !(Number.isInteger(m.dataPoints) && m.dataPoints >= 0)) return 'Data Points must be a whole number, 0 or more'
  if (m.powerConsumption.trim().startsWith('-')) return 'Power Consumption must be 0 or more'
}

const mepIsEmpty = (m: Mep) => m.dataPoints == null && Object.entries(m).every(([k, v]) => k === 'dataPoints' || !String(v ?? '').trim())

/**
 * Where an MEP record belongs: an equipment (Equipment Specs, shared by every department) or one manual
 * line. Equipment not linked to Equipment Specs yet still reads the record of its asset, until it is linked.
 */
export type MepTarget = { specId: string } | { lineId: string }
type MepSource = MepTarget | { equipmentId: string }

const mepFilter = (t: MepSource) => 'specId' in t ? `_tnd_equipmentspec_value eq ${t.specId} and statecode eq 0`
  : 'equipmentId' in t ? `_tnd_equipment_value eq ${t.equipmentId} and statecode eq 0`
  : `_tnd_roomequipmentline_value eq ${t.lineId} and statecode eq 0`

/** The active MEP record for an equipment or a manual line, with its id, for editing. */
export async function getMepRecord(target: MepSource): Promise<{ id: string; mep: Mep } | undefined> {
  const rows = unwrap(await getAllRows(Tnd_mepsService, { filter: mepFilter(target), top: 1 }), 'Load MEP requirements')
  const r = rows[0] as unknown as Row | undefined
  return r ? { id: String(r.tnd_mepid), mep: toMep(r) } : undefined
}

/**
 * Saves MEP requirements for an equipment (applies in every department that uses it) or for a manual line.
 * Clearing every field deactivates the record (nothing is deleted).
 */
export async function saveMep(target: MepTarget, name: string, mep: Mep): Promise<void> {
  const current = await getMepRecord(target)
  const equipmentName = name
  const t = (v: string) => v.trim() || null
  const rec: Row = {
    tnd_name: equipmentName, tnd_powersupply: t(mep.powerSupply), tnd_consumption: t(mep.powerConsumption),
    tnd_datapoints: mep.dataPoints ?? null, tnd_hotwater: t(mep.hotWater), tnd_coldwater: t(mep.coldWater),
    tnd_treatmentwater: t(mep.treatmentWater), tnd_o2: t(mep.o2), tnd_medicalair: t(mep.medicalAir),
    tnd_scavenging: t(mep.scavenging), tnd_drain: t(mep.drain), tnd_notes: t(mep.notes),
  }
  if (mepIsEmpty(mep)) {
    if (current) unwrap(await Tnd_mepsService.update(current.id, asRec({ statecode: 1, statuscode: 2 })), 'Deactivate MEP requirements')
    return
  }
  if (current) {
    unwrap(await Tnd_mepsService.update(current.id, asRec(rec)), 'Save MEP requirements')
  } else {
    if ('specId' in target) rec['tnd_EquipmentSpec@odata.bind'] = bind('tnd_equipmentspecs', target.specId)
    else rec['tnd_RoomEquipmentLine@odata.bind'] = bind(ES.lines, target.lineId)
    unwrap(await Tnd_mepsService.create(asRec(rec)), 'Save MEP requirements')
  }
}

/** FR-06: the line's MEP — its own (manual lines), else its equipment's — or undefined ("No mapped MEP record"). */
export async function getMep(line: Pick<EquipmentLine, 'id' | 'refId' | 'specId' | 'equipmentId'>): Promise<Mep | undefined> {
  const own = line.refId ? undefined : await getMepRecord({ lineId: line.id })
  if (own) return own.mep
  const specId = await getLineSpecId(line)
  if (specId) return (await getMepRecord({ specId }))?.mep
  return line.equipmentId ? (await getMepRecord({ equipmentId: line.equipmentId }))?.mep : undefined
}

/** All active MEP records, by the line, reference equipment, specification or asset they apply to; read with mepForLine(). */
export async function listMeps(): Promise<Map<string, Mep>> {
  const [meps, refs] = await Promise.all([
    getAllRows(Tnd_mepsService, { filter: 'statecode eq 0' }), getAllRows(Tnd_deptequiprefsService),
  ])
  const rows = unwrap(meps, 'Load MEP requirements')
  const m = new Map<string, Mep>()
  for (const x of rows) {
    const r = x as unknown as Row
    const spec = lookup(r, 'tnd_equipmentspec'), eq = lookup(r, 'tnd_equipment'), line = lookup(r, 'tnd_roomequipmentline')
    const key = spec ? `spec:${spec}` : eq ? `eq:${eq}` : line ? `line:${line}` : undefined
    if (key && !m.has(key)) m.set(key, toMep(r))
  }
  for (const x of unwrap(refs, 'Load department equipment reference')) {
    const ref = toReference(x as unknown as Row)
    const mep = m.get(ref.specId ? `spec:${ref.specId}` : `eq:${ref.equipmentId}`)
    if (mep) m.set(`ref:${ref.id}`, mep)
  }
  return m
}

export const mepForLine = (meps: Map<string, Mep>, l: Pick<EquipmentLine, 'id' | 'refId' | 'specId'>) =>
  l.refId ? meps.get(`ref:${l.refId}`) : meps.get(`line:${l.id}`) ?? meps.get(`spec:${l.specId}`)

/* ---------- FR-04a: departments ---------- */

export async function addDepartment(projectId: string, master: { id: string; name: string }, floor: string, label = ''): Promise<ProjectDepartment> {
  const rec: Row = {
    tnd_name: [master.name, label.trim()].filter(Boolean).join(' – ').slice(0, 100),
    tnd_floor: floor.trim() || undefined,
    tnd_departmentlabel: label.trim() || undefined,
    'tnd_Project@odata.bind': bind(ES.projects, projectId),
    'tnd_Department@odata.bind': bind(ES.departments, master.id),
  }
  const r = unwrap(await Tnd_projectdepartmentsService.create(asRec(rec)), 'Add department')
  return { id: r.tnd_projectdepartmentid, projectId, departmentId: master.id, departmentName: master.name, floor: floor.trim(), label: label.trim() }
}

/* ---------- Deactivate / restore (instead of delete) ---------- */

// Dataverse state: Active = 0 / status 1, Inactive = 1 / status 2. The project tree only loads active
// records, so an inactive department (with its rooms and lines) or room (with its lines) drops out of
// the Workspace, Budget, Dashboard, Offers and Reports. Nothing is deleted; restoring brings it all back.
const ACTIVE_STATE = { statecode: 0, statuscode: 1 }
const INACTIVE_STATE = { statecode: 1, statuscode: 2 }

export async function setDepartmentActive(id: string, active: boolean): Promise<void> {
  unwrap(await Tnd_projectdepartmentsService.update(id, asRec(active ? ACTIVE_STATE : INACTIVE_STATE)), active ? 'Restore department' : 'Deactivate department')
}

export async function setRoomActive(id: string, active: boolean): Promise<void> {
  unwrap(await Tnd_roomsService.update(id, asRec(active ? ACTIVE_STATE : INACTIVE_STATE)), active ? 'Restore room' : 'Deactivate room')
}

/** Inactive departments of the project, and inactive rooms that sit in its active departments. */
export async function listInactive(projectId: string, activeDeptIds: string[]): Promise<{ departments: ProjectDepartment[]; rooms: Room[] }> {
  const deptRows = unwrap(await getAllRows(Tnd_projectdepartmentsService, { filter: `_tnd_project_value eq ${projectId} and statecode eq 1`, orderBy: ['tnd_name asc'] }), 'Load inactive departments')
  const departments = deptRows.map((x) => {
    const r = x as unknown as Row
    return {
      id: String(r.tnd_projectdepartmentid), projectId, departmentId: (r._tnd_department_value as string) ?? '',
      departmentName: String(r.tnd_departmentname ?? r.tnd_name ?? ''), floor: String(r.tnd_floor ?? ''), label: String(r.tnd_departmentlabel ?? ''),
    }
  })
  const rooms: Room[] = []
  if (activeDeptIds.length) {
    const filter = `(${activeDeptIds.map((id) => `_tnd_projectdepartment_value eq ${id}`).join(' or ')}) and statecode eq 1`
    const roomRows = unwrap(await getAllRows(Tnd_roomsService, { filter, orderBy: ['tnd_roommark asc'] }), 'Load inactive rooms')
    for (const x of roomRows) {
      const r = x as unknown as Row
      rooms.push({
        id: String(r.tnd_roomid), projectDepartmentId: (r._tnd_projectdepartment_value as string) ?? '',
        roomMark: String(r.tnd_roommark ?? r.tnd_name ?? ''), remarkableSpot: String(r.tnd_remarkablespot ?? ''), beds: Number(r.tnd_noofbeds ?? 0),
      })
    }
  }
  return { departments, rooms }
}

/* ---------- FR-04b: rooms ---------- */

export interface RoomInput { roomMark: string; remarkableSpot: string; beds: number }

export async function addRoom(projectDepartmentId: string, i: RoomInput): Promise<Room> {
  const rec: Row = {
    tnd_name: i.roomMark.trim(), tnd_roommark: i.roomMark.trim(), tnd_remarkablespot: i.remarkableSpot.trim() || undefined,
    tnd_noofbeds: i.beds, 'tnd_ProjectDepartment@odata.bind': bind(ES.projectDepartments, projectDepartmentId),
  }
  const r = unwrap(await Tnd_roomsService.create(asRec(rec)), 'Add room')
  return { id: r.tnd_roomid, projectDepartmentId, roomMark: i.roomMark.trim(), remarkableSpot: i.remarkableSpot.trim(), beds: i.beds }
}

/**
 * Saves a room and recalculates its Per-Bed lines (FR-04b AC-04). Standardized Qty always follows
 * the new bed count; Required Qty follows only where it was still equal to the old standard,
 * so a planner's manual override is never lost (NFR-01).
 */
export async function updateRoom(room: Room, i: RoomInput, lines: EquipmentLine[]): Promise<{ room: Room; lines: EquipmentLine[] }> {
  const changed: EquipmentLine[] = []
  if (i.beds !== room.beds) {
    for (const l of lines) {
      if (l.roomId !== room.id || l.quantityBasis !== BASIS.PerBed) continue
      const newQty = standardQty(l.quantityBasis, l.factor, i.beds)
      const oldQty = standardQty(l.quantityBasis, l.factor, room.beds)
      const next: EquipmentLine = {
        ...l,
        standardizedQty: l.refId ? newQty : l.standardizedQty,
        requiredQty: l.requiredQty === oldQty ? newQty : l.requiredQty,
      }
      if (next.standardizedQty === l.standardizedQty && next.requiredQty === l.requiredQty) continue
      unwrap(await Tnd_roomequipmentlinesService.update(l.id, asRec({ tnd_standardizedqty: next.standardizedQty, tnd_requiredqty: next.requiredQty })), `Recalculate ${l.name}`)
      changed.push(next)
    }
  }
  // Last, so if a line fails the room keeps its old bed count and saving again finishes the job.
  unwrap(await Tnd_roomsService.update(room.id, asRec({
    tnd_name: i.roomMark.trim(), tnd_roommark: i.roomMark.trim(), tnd_remarkablespot: i.remarkableSpot.trim(), tnd_noofbeds: i.beds,
  })), 'Save room')
  return { room: { ...room, roomMark: i.roomMark.trim(), remarkableSpot: i.remarkableSpot.trim(), beds: i.beds }, lines: changed }
}

/* ---------- FR-05a: equipment lines ---------- */

/** AC-01: adds a line from the governed standard; Standardized and Required Qty start equal. */
export async function addLineFromReference(room: Room, ref: Reference): Promise<EquipmentLine> {
  const qty = standardQty(ref.quantityBasis, ref.standardQty, room.beds)
  const rec: Row = {
    tnd_name: ref.name, 'tnd_Room@odata.bind': bind(ES.rooms, room.id), 'tnd_DeptEquipRef@odata.bind': bind(ES.references, ref.id),
    tnd_factor: ref.standardQty, tnd_standardizedqty: qty, tnd_requiredqty: qty, tnd_isremoved: false,
    tnd_brand: ref.brand || undefined, tnd_model: ref.model || undefined,
  }
  if (ref.equipmentId) rec['tnd_Equipment@odata.bind'] = bind(ES.assets, ref.equipmentId)
  if (ref.quantityBasis != null) rec.tnd_quantitybasis = ref.quantityBasis
  if (ref.essentiality != null) rec.tnd_essentiality = ref.essentiality
  const r = unwrap(await Tnd_roomequipmentlinesService.create(asRec(rec)), `Add ${ref.name}`)
  return {
    id: r.tnd_roomequipmentlineid, roomId: room.id, name: ref.name, refId: ref.id, equipmentId: ref.equipmentId,
    quantityBasis: ref.quantityBasis, factor: ref.standardQty, essentiality: ref.essentiality, brand: ref.brand, model: ref.model,
    standardizedQty: qty, requiredQty: qty, isRemoved: false,
  }
}

export interface ManualLineInput {
  /** The Equipment Specs entry it was picked from; empty only on earlier lines with a typed name. */
  specId?: string
  name: string; equipmentType?: number; quantityBasis?: number; factor: number; essentiality?: number; brand: string; model: string
}

/** AC-02: manual line, no governed reference (RefEquipID empty), so no standard to vary from. */
export async function addManualLine(room: Room, i: ManualLineInput): Promise<EquipmentLine> {
  const qty = standardQty(i.quantityBasis, i.factor, room.beds)
  const rec: Row = {
    tnd_name: i.name.trim(), 'tnd_Room@odata.bind': bind(ES.rooms, room.id), tnd_factor: i.factor,
    tnd_standardizedqty: 0, tnd_requiredqty: qty, tnd_isremoved: false,
    tnd_brand: i.brand.trim() || undefined, tnd_model: i.model.trim() || undefined,
  }
  if (i.specId) rec['tnd_EquipmentSpec@odata.bind'] = bind('tnd_equipmentspecs', i.specId)
  if (i.equipmentType != null) rec.tnd_equipmenttype = i.equipmentType
  if (i.quantityBasis != null) rec.tnd_quantitybasis = i.quantityBasis
  if (i.essentiality != null) rec.tnd_essentiality = i.essentiality
  const r = unwrap(await Tnd_roomequipmentlinesService.create(asRec(rec)), `Add ${i.name}`)
  return {
    id: r.tnd_roomequipmentlineid, roomId: room.id, name: i.name.trim(), specId: i.specId, equipmentType: i.equipmentType, quantityBasis: i.quantityBasis,
    factor: i.factor, essentiality: i.essentiality, brand: i.brand.trim(), model: i.model.trim(),
    standardizedQty: 0, requiredQty: qty, isRemoved: false,
  }
}

/**
 * Edits a manual line (lines from the governed standard are edited in Department Equipment Reference).
 * Required Qty is recalculated only when the basis or quantity changes, so a manual override survives other edits.
 */
export async function updateManualLine(line: EquipmentLine, room: Room, i: ManualLineInput): Promise<EquipmentLine> {
  if (line.refId) throw new Error('Lines from the governed standard are edited in Department Equipment Reference')
  const basisChanged = i.quantityBasis !== line.quantityBasis || i.factor !== line.factor
  const requiredQty = basisChanged ? standardQty(i.quantityBasis, i.factor, room.beds) : line.requiredQty
  const rec: Row = {
    tnd_name: i.name.trim(), tnd_factor: i.factor, tnd_requiredqty: requiredQty,
    tnd_brand: i.brand.trim() || null, tnd_model: i.model.trim() || null,
    tnd_equipmenttype: i.equipmentType ?? null, tnd_quantitybasis: i.quantityBasis ?? null, tnd_essentiality: i.essentiality ?? null,
  }
  if (i.specId !== line.specId) rec['tnd_EquipmentSpec@odata.bind'] = i.specId ? bind('tnd_equipmentspecs', i.specId) : null
  unwrap(await Tnd_roomequipmentlinesService.update(line.id, asRec(rec)), `Save ${i.name}`)
  return {
    ...line, name: i.name.trim(), specId: i.specId, equipmentType: i.equipmentType, quantityBasis: i.quantityBasis, factor: i.factor,
    essentiality: i.essentiality, brand: i.brand.trim(), model: i.model.trim(), requiredQty,
  }
}

/**
 * Deactivates a manual line: it leaves the active plan (Budget, Reports, Dashboard skip removed lines)
 * but the record is kept and can be restored. Nothing is deleted.
 */
export async function deactivateManualLine(line: EquipmentLine): Promise<void> {
  if (line.refId) throw new Error('Lines from the governed standard are removed with Clear Room')
  unwrap(await Tnd_roomequipmentlinesService.update(line.id, asRec({ tnd_isremoved: true })), `Deactivate ${line.name}`)
}

/** AC-03..05: saves an edited Required Qty. Standardized Qty is never touched (NFR-01). */
export async function saveRequiredQty(lineId: string, qty: number): Promise<void> {
  unwrap(await Tnd_roomequipmentlinesService.update(lineId, asRec({ tnd_requiredqty: qty })), 'Save Required Qty')
}

/**
 * FR-05b: marks the selected lines removed (standard or manual). Nothing is deleted: a standard line keeps its
 * Standardized Qty for variance reporting, and every line can be restored. Calls onCleared per line so a
 * failure part-way still reflects the lines that were cleared.
 */
export async function clearRoom(lines: EquipmentLine[], onCleared?: (id: string) => void): Promise<string[]> {
  const targets = lines.filter((l) => !l.isRemoved)
  const done: string[] = []
  for (const l of targets) {
    unwrap(await Tnd_roomequipmentlinesService.update(l.id, asRec({ tnd_isremoved: true })), `Clear ${l.name}`)
    done.push(l.id)
    onCleared?.(l.id)
  }
  return done
}

/** Puts a removed standard line back into the active plan. */
export async function restoreLine(lineId: string): Promise<void> {
  unwrap(await Tnd_roomequipmentlinesService.update(lineId, asRec({ tnd_isremoved: false })), 'Restore line')
}
