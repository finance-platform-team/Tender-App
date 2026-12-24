// Writes for Design Intake (FR-01, FR-03). Each returns the app-side record so the
// shared project state can be updated immediately, without a reload.
import {
  Tnd_boqprojectsService, Tnd_projectdepartmentsService, Tnd_roomequipmentlinesService, Tnd_roomsService, Tnd_sourcefilesService,
} from '../generated'
import { APPROVAL, today } from './choices'
import { bind, loadProjectTree, unwrap } from './repo'
import type { BusinessUnitRef, EquipmentLine, Project, ProjectDepartment, Room, SourceFile } from './types'
import { listMeps, saveMep, setDepartmentActive, type Mep } from './workspace'

// Dataverse sets owner and state on create; the generated Base types still list them as required.
type CreateArg<S extends { create: (r: never) => unknown }> = Parameters<S['create']>[0]
const asCreate = <S extends { create: (r: never) => unknown }>(_svc: S, rec: Record<string, unknown>) => rec as unknown as CreateArg<S>

const ES = {
  projects: 'tnd_boqprojects',
  projectDepartments: 'tnd_projectdepartments',
  rooms: 'tnd_rooms',
  departments: 'cr603_chklst_departmentses',
  references: 'tnd_deptequiprefs',
  assets: 'cr603_assetses',
} as const

export type CreationMode = 'blank' | 'baseline' | 'later'

export interface NewProjectInput {
  mode: CreationMode
  name: string
  /** The hospital the project is for. */
  businessUnit: BusinessUnitRef
  projectType?: number
  budgetCurrency?: number
  creationDate: string
  designRevision?: string
  baselineId?: string
}

const INTAKE = { Start: 932100000, Later: 932100001 } as const

/** FR-01: creates the project; for a baseline copy, also duplicates its department/room/equipment tree. */
export async function createProject(input: NewProjectInput, onProgress?: (msg: string) => void): Promise<Project> {
  const rec: Record<string, unknown> = {
    tnd_name: input.name.trim(),
    tnd_hospital: input.businessUnit.name,
    // A new hospital with no Business Unit yet is saved by name only.
    ...(input.businessUnit.id && { 'tnd_BusinessUnit@odata.bind': bind('businessunits', input.businessUnit.id) }),
    tnd_creationdate: input.creationDate,
    tnd_designintakemode: input.mode === 'later' ? INTAKE.Later : INTAKE.Start,
    tnd_approvalstatus: APPROVAL.Pending,
  }
  if (input.projectType != null) rec.tnd_projecttype = input.projectType
  if (input.budgetCurrency != null) rec.tnd_budgetcurrency = input.budgetCurrency
  if (input.designRevision?.trim()) rec.tnd_designrevision = input.designRevision.trim()
  if (input.mode === 'baseline' && input.baselineId) rec['tnd_SourceBaselineProject@odata.bind'] = bind(ES.projects, input.baselineId)

  const created = unwrap(await Tnd_boqprojectsService.create(asCreate(Tnd_boqprojectsService, rec)), 'Create project')
  // Project Code is a Dataverse auto-number (PRJ-xxxx); read it back after create.
  const fresh = await Tnd_boqprojectsService.get(created.tnd_boqprojectid, { select: ['tnd_projectcode'] })
  const code = (fresh.success && fresh.data?.tnd_projectcode) || created.tnd_projectcode || ''
  const project: Project = {
    id: created.tnd_boqprojectid,
    name: rec.tnd_name as string,
    code,
    hospital: input.businessUnit.name,
    businessUnitId: input.businessUnit.id || undefined,
    country: input.businessUnit.region,
    projectType: input.projectType,
    budgetCurrency: input.budgetCurrency,
    creationDate: input.creationDate,
    designIntakeMode: rec.tnd_designintakemode as number,
    designRevision: (rec.tnd_designrevision as string | undefined) ?? '',
    approvalStatus: APPROVAL.Pending,
    sourceBaselineId: input.mode === 'baseline' ? input.baselineId : undefined,
  }

  if (input.mode === 'baseline' && input.baselineId) {
    try { await copyTree(input.baselineId, project.id, onProgress) } catch (e) {
      // Half a plan must not look like a finished copy. Names stay reserved on inactive projects, so this one gives its name back.
      const failed = `${project.name} (copy failed ${created.tnd_boqprojectid.slice(0, 8)})`
      await Tnd_boqprojectsService.update(project.id, { tnd_name: failed, statecode: 1, statuscode: 2 } as unknown as Parameters<typeof Tnd_boqprojectsService.update>[1]).catch(() => undefined)
      throw new Error(`The project wasn't created because copying the baseline failed. Please try again. ${(e as Error).message}`)
    }
  }
  return project
}

/** Runs fn over items, `size` at a time, so a large baseline copies in parallel without flooding the connector. */
async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

/** AC-04: copies departments, rooms and equipment lines only; offers and evaluations are not copied. */
async function copyTree(fromProjectId: string, toProjectId: string, onProgress?: (msg: string) => void) {
  const src = await loadProjectTree(fromProjectId)
  await copyParts(src, toProjectId, (done, total) => onProgress?.(`Copying baseline structure… ${done} of ${total}`))
}

/**
 * Copies one department from another project into this one, with only the rooms and equipment lines
 * the planner picked. Quantities (Standardized and Required) are copied as they are; a new label
 * can tell the copy apart. Manual lines bring their MEP requirements.
 */
export async function copyDepartment(
  toProjectId: string,
  src: { department: ProjectDepartment; rooms: Room[]; lines: EquipmentLine[] },
  label: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ department: ProjectDepartment; rooms: Room[]; lines: EquipmentLine[] }> {
  const res: CopiedParts = { departments: [], rooms: [], lines: [] }
  try {
    await copyParts(
      { departments: [{ ...src.department, label: label.trim() }], rooms: src.rooms, lines: src.lines.filter((l) => !l.isRemoved) },
      toProjectId, onProgress, res,
    )
  } catch (e) {
    // Take the half-copied department out of the plan; a retry starts clean.
    for (const d of res.departments) await setDepartmentActive(d.id, false).catch(() => undefined)
    throw new Error(`The department wasn't copied. Please try again. ${(e as Error).message}`)
  }
  return { department: res.departments[0], rooms: res.rooms, lines: res.lines }
}

interface CopiedParts { departments: ProjectDepartment[]; rooms: Room[]; lines: EquipmentLine[] }

/** Creates the given departments, their rooms and lines under toProjectId; adds each created record to `out`. */
async function copyParts(
  src: { departments: ProjectDepartment[]; rooms: Room[]; lines: EquipmentLine[] },
  toProjectId: string,
  onProgress?: (done: number, total: number) => void,
  out: CopiedParts = { departments: [], rooms: [], lines: [] },
): Promise<void> {
  const deptMap = new Map<string, string>()
  const roomMap = new Map<string, string>()
  let done = 0
  const total = src.departments.length + src.rooms.length + src.lines.length
  const tick = () => onProgress?.(++done, total)

  await inBatches(src.departments, 5, async (d) => {
    const rec: Record<string, unknown> = {
      tnd_name: [d.departmentName, d.label].filter(Boolean).join(' – ').slice(0, 100),
      tnd_floor: d.floor || undefined,
      tnd_departmentlabel: d.label || undefined,
      'tnd_Project@odata.bind': bind(ES.projects, toProjectId),
      'tnd_Department@odata.bind': bind(ES.departments, d.departmentId),
    }
    const r = unwrap(await Tnd_projectdepartmentsService.create(asCreate(Tnd_projectdepartmentsService, rec)), `Copy department ${d.departmentName}`)
    deptMap.set(d.id, r.tnd_projectdepartmentid)
    out.departments.push({ ...d, id: r.tnd_projectdepartmentid, projectId: toProjectId })
    tick()
  })
  await inBatches(src.rooms, 5, async (room) => {
    const pd = deptMap.get(room.projectDepartmentId)
    if (!pd) return
    const rec: Record<string, unknown> = {
      tnd_name: room.roomMark,
      tnd_roommark: room.roomMark,
      tnd_remarkablespot: room.remarkableSpot || undefined,
      tnd_noofbeds: room.beds,
      'tnd_ProjectDepartment@odata.bind': bind(ES.projectDepartments, pd),
    }
    const r = unwrap(await Tnd_roomsService.create(asCreate(Tnd_roomsService, rec)), `Copy room ${room.roomMark}`)
    roomMap.set(room.id, r.tnd_roomid)
    out.rooms.push({ ...room, id: r.tnd_roomid, projectDepartmentId: pd })
    tick()
  })
  // Manual lines carry their own MEP record; copy it with the line.
  const manualMeps = src.lines.some((l) => !l.refId) ? await listMeps() : new Map<string, Mep>()
  await inBatches(src.lines, 5, async (l) => {
    const roomId = roomMap.get(l.roomId)
    if (!roomId) return
    const rec: Record<string, unknown> = {
      tnd_name: l.name,
      'tnd_Room@odata.bind': bind(ES.rooms, roomId),
      tnd_factor: l.factor,
      tnd_brand: l.brand || undefined,
      tnd_model: l.model || undefined,
      tnd_standardizedqty: l.standardizedQty,
      tnd_requiredqty: l.requiredQty,
      tnd_isremoved: l.isRemoved,
    }
    if (l.refId) rec['tnd_DeptEquipRef@odata.bind'] = bind(ES.references, l.refId)
    if (l.equipmentId) rec['tnd_Equipment@odata.bind'] = bind(ES.assets, l.equipmentId)
    if (l.specId) rec['tnd_EquipmentSpec@odata.bind'] = bind('tnd_equipmentspecs', l.specId)
    if (l.equipmentType != null) rec.tnd_equipmenttype = l.equipmentType
    if (l.quantityBasis != null) rec.tnd_quantitybasis = l.quantityBasis
    if (l.essentiality != null) rec.tnd_essentiality = l.essentiality
    const created = unwrap(await Tnd_roomequipmentlinesService.create(asCreate(Tnd_roomequipmentlinesService, rec)), `Copy line ${l.name}`)
    const mep = l.refId ? undefined : manualMeps.get(`line:${l.id}`)
    if (mep) await saveMep({ lineId: created.tnd_roomequipmentlineid }, l.name, mep)
    out.lines.push({ ...l, id: created.tnd_roomequipmentlineid, roomId })
    tick()
  })
}

export interface ProjectSetupInput {
  /** Left out on a project whose hospital was typed before the list existed: the typed name is kept. */
  businessUnit?: BusinessUnitRef
  designRevision: string
  approvalStatus?: number
  /** Only for a project saved without one; a set currency is not changed here. */
  budgetCurrency?: number
}

/**
 * The project's Price Lock Date after a status change: marking the project Done freezes Budget prices at that
 * moment (kept if already frozen); any other status (Pending) unfreezes them. Undefined means "leave as is".
 */
export function nextPriceLock(current: { priceLockDate?: string }, nextStatus: number | undefined, now = new Date()): string | null | undefined {
  if (nextStatus !== APPROVAL.Done) return current.priceLockDate ? null : undefined
  return current.priceLockDate ? undefined : now.toISOString()
}

/** FR-03 AC-01: saves the approved project setup. Project Code is a system auto-number and is never written. */
export async function saveProjectSetup(id: string, s: ProjectSetupInput, current: { priceLockDate?: string }): Promise<{ priceLockDate?: string }> {
  const rec: Record<string, unknown> = {
    tnd_designrevision: s.designRevision.trim(),
    tnd_approvalstatus: s.approvalStatus ?? null,
  }
  if (s.budgetCurrency != null) rec.tnd_budgetcurrency = s.budgetCurrency
  if (s.businessUnit) {
    rec.tnd_hospital = s.businessUnit.name
    // A new hospital (no Business Unit yet) unlinks any unit picked before.
    rec['tnd_BusinessUnit@odata.bind'] = s.businessUnit.id ? bind('businessunits', s.businessUnit.id) : null
  }
  const lock = nextPriceLock(current, s.approvalStatus)
  if (lock !== undefined) rec.tnd_pricelockdate = lock
  unwrap(await Tnd_boqprojectsService.update(id, rec as Parameters<typeof Tnd_boqprojectsService.update>[1]), 'Save project setup')
  return { priceLockDate: lock === undefined ? current.priceLockDate : lock ?? undefined }
}

/** Links a project's hospital to its Business Unit right away (name and lookup only; nothing else on the setup). */
export async function linkProjectHospital(id: string, unit: BusinessUnitRef): Promise<void> {
  unwrap(await Tnd_boqprojectsService.update(id, {
    tnd_hospital: unit.name, 'tnd_BusinessUnit@odata.bind': bind('businessunits', unit.id),
  } as unknown as Parameters<typeof Tnd_boqprojectsService.update>[1]), 'Link hospital')
}

export const MAX_SOURCE_FILE_BYTES = 10 * 1024 * 1024 // tnd_file MaxSizeInKB = 10240

/** FR-03 AC-02: registers a source file against the project's current Design Revision. */
export async function addSourceFile(projectId: string, file: File, designRevision: string): Promise<SourceFile> {
  const rec: Record<string, unknown> = {
    tnd_name: file.name,
    tnd_designrevision: designRevision || undefined,
    tnd_uploaddate: today(),
    'tnd_Project@odata.bind': bind(ES.projects, projectId),
  }
  const created = unwrap(await Tnd_sourcefilesService.create(asCreate(Tnd_sourcefilesService, rec)), 'Register source file')
  const id = created.tnd_sourcefileid
  const up = await Tnd_sourcefilesService.upload(id, 'tnd_file', file, file.name)
  if (!up.success) {
    // Don't leave a file row without its file.
    await Tnd_sourcefilesService.delete(id).catch(() => undefined)
    unwrap(up, 'Upload file')
  }
  return { id, projectId, name: file.name, designRevision, uploadDate: rec.tnd_uploaddate as string }
}
