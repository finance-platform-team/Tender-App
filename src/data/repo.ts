// Read access to the Tender BOQ tables. Writes are added screen by screen.
import type { IOperationResult } from '@microsoft/power-apps/data'
import {
  BusinessunitsService, Cr603_chklst_departmentsesService, Tnd_boqprojectsService, Tnd_projectdepartmentsService,
  Tnd_roomequipmentlinesService, Tnd_roomsService, Tnd_sourcefilesService,
} from '../generated'
import type { IGetAllOptions } from '../generated/models/CommonModels'
import type { Tnd_boqprojects } from '../generated/models/Tnd_boqprojectsModel'
import type { Tnd_projectdepartments } from '../generated/models/Tnd_projectdepartmentsModel'
import type { Tnd_rooms } from '../generated/models/Tnd_roomsModel'
import type { Tnd_roomequipmentlines } from '../generated/models/Tnd_roomequipmentlinesModel'
import type { Tnd_sourcefiles } from '../generated/models/Tnd_sourcefilesModel'
import type { Cr603_chklst_departmentses } from '../generated/models/Cr603_chklst_departmentsesModel'
import { Country, label, toChoice } from './choices'
import type { BusinessUnitRef, DepartmentMaster, EquipmentLine, Project, ProjectDepartment, ProjectTree, Room, SourceFile } from './types'

/** Returns data or throws a readable error. */
export function unwrap<T>(r: IOperationResult<T>, what: string): T {
  if (!r.success) {
    const msg = (r.error as { message?: string } | undefined)?.message ?? 'Unknown error'
    // Dataverse names the missing privilege; say it in words the user can act on.
    if (/missing prv|privilege/i.test(msg)) throw new Error(`${what}: you don't have permission. Ask an administrator to check your Tender role.`)
    throw new Error(`${what}: ${msg}`)
  }
  return r.data
}

/** Dataverse's largest page. The SDK asks for 500 unless told otherwise and never fetches the next page by itself. */
const PAGE_SIZE = 5000

/**
 * getAll that really returns every row: without it a list stops at the first page with no error, so a large
 * project would show too few lines and too low a budget. A failed page fails the whole read.
 */
export async function getAllRows<T>(
  service: { getAll: (o?: IGetAllOptions) => Promise<IOperationResult<T[]>> }, options: IGetAllOptions = {},
): Promise<IOperationResult<T[]>> {
  if (options.top) return service.getAll(options)
  const rows: T[] = []
  let skipToken: string | undefined
  do {
    const r = await service.getAll({ ...options, maxPageSize: PAGE_SIZE, ...(skipToken && { skipToken }) })
    if (!r.success) return r
    rows.push(...r.data)
    if (r.skipToken && r.skipToken === skipToken) throw new Error('Loading stopped: Dataverse returned the same page twice')
    skipToken = r.skipToken
  } while (skipToken)
  return { success: true, data: rows }
}

/** The name of a stored file. Dataverse keeps Arabic letters and symbols percent-encoded ("%D8%B9…"). */
export function fileName(r: Record<string, unknown>, column: string): string {
  const v = r[column] == null ? '' : String(r[column])
  try { return decodeURIComponent(v) } catch { return v } // a plain name that contains "%"
}

/** Value for a "Lookup@odata.bind" field. */
export const bind = (entitySet: string, id: string) => `/${entitySet}(${id})`

type Row = Record<string, unknown>
const str = (r: Row, k: string) => (r[k] == null ? '' : String(r[k]))
const num = (r: Row, k: string) => (r[k] == null || r[k] === '' ? 0 : Number(r[k]))
const lookup = (r: Row, k: string) => (r[`_${k}_value`] as string | undefined) || undefined
const day = (v: unknown) => (v ? String(v).slice(0, 10) : undefined)

/** OData "field eq a or field eq b …" in chunks, to stay under URL limits. */
function chunks(ids: string[], size = 40): string[][] {
  const out: string[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}
const anyOf = (field: string, ids: string[]) => ids.map((id) => `${field} eq ${id}`).join(' or ')

const ACTIVE = 'statecode eq 0'

export function toProject(x: Tnd_boqprojects, regions?: Map<string, string>): Project {
  const r = x as unknown as Row
  return {
    id: x.tnd_boqprojectid,
    name: str(r, 'tnd_name'),
    code: str(r, 'tnd_projectcode'),
    hospital: str(r, 'tnd_hospital'),
    businessUnitId: lookup(r, 'tnd_businessunit'),
    country: regions?.get(lookup(r, 'tnd_businessunit') ?? '') || label(Country, toChoice(r.tnd_country)),
    projectType: toChoice(r.tnd_projecttype),
    budgetCurrency: toChoice(r.tnd_budgetcurrency),
    creationDate: day(r.tnd_creationdate),
    designIntakeMode: toChoice(r.tnd_designintakemode),
    designRevision: str(r, 'tnd_designrevision'),
    approvalStatus: toChoice(r.tnd_approvalstatus),
    sourceBaselineId: lookup(r, 'tnd_sourcebaselineproject'),
    priceLockDate: str(r, 'tnd_pricelockdate') || undefined,
  }
}

function toProjectDepartment(x: Tnd_projectdepartments): ProjectDepartment {
  const r = x as unknown as Row
  return {
    id: x.tnd_projectdepartmentid,
    projectId: lookup(r, 'tnd_project') ?? '',
    departmentId: lookup(r, 'tnd_department') ?? '',
    departmentName: str(r, 'tnd_departmentname') || str(r, 'tnd_name'),
    floor: str(r, 'tnd_floor'),
    label: str(r, 'tnd_departmentlabel'),
  }
}

function toRoom(x: Tnd_rooms): Room {
  const r = x as unknown as Row
  return {
    id: x.tnd_roomid,
    projectDepartmentId: lookup(r, 'tnd_projectdepartment') ?? '',
    roomMark: str(r, 'tnd_roommark') || str(r, 'tnd_name'),
    remarkableSpot: str(r, 'tnd_remarkablespot'),
    beds: num(r, 'tnd_noofbeds'),
  }
}

function toLine(x: Tnd_roomequipmentlines): EquipmentLine {
  const r = x as unknown as Row
  return {
    id: x.tnd_roomequipmentlineid,
    roomId: lookup(r, 'tnd_room') ?? '',
    name: str(r, 'tnd_name'),
    refId: lookup(r, 'tnd_deptequipref'),
    equipmentId: lookup(r, 'tnd_equipment'),
    specId: lookup(r, 'tnd_equipmentspec'),
    equipmentType: toChoice(r.tnd_equipmenttype),
    quantityBasis: toChoice(r.tnd_quantitybasis),
    factor: r.tnd_factor == null ? 1 : num(r, 'tnd_factor'),
    essentiality: toChoice(r.tnd_essentiality),
    brand: str(r, 'tnd_brand'),
    model: str(r, 'tnd_model'),
    standardizedQty: num(r, 'tnd_standardizedqty'),
    requiredQty: num(r, 'tnd_requiredqty'),
    isRemoved: r.tnd_isremoved === true || r.tnd_isremoved === 'true',
  }
}

function toSourceFile(x: Tnd_sourcefiles): SourceFile {
  const r = x as unknown as Row
  return {
    id: x.tnd_sourcefileid,
    projectId: lookup(r, 'tnd_project') ?? '',
    name: fileName(r, 'tnd_file_name') || str(r, 'tnd_name'),
    designRevision: str(r, 'tnd_designrevision'),
    uploadDate: day(r.tnd_uploaddate),
  }
}

export async function listProjects(): Promise<Project[]> {
  const [res, units] = await Promise.all([
    getAllRows(Tnd_boqprojectsService, { filter: ACTIVE, orderBy: ['tnd_name asc'] }),
    // Only adds the region to each project, so the app still opens without it.
    listBusinessUnits().catch((): BusinessUnitRef[] => []),
  ])
  const regions = new Map(units.map((u) => [u.id, u.region]))
  return unwrap(res, 'Load projects').map((x) => toProject(x, regions))
}

/** cr603_application_tag value marking the business units that are hospitals in the planning system. */
export const PLANNING_SYSTEM_TAG = 989230004

/** Active business units, each with its region and whether it carries the Planning System tag (a hospital). */
export async function listBusinessUnits(): Promise<(BusinessUnitRef & { hospital: boolean })[]> {
  const rows = unwrap(await getAllRows(BusinessunitsService, {
    select: ['businessunitid', 'name', '_cr603_region_value', 'cr603_application_tag'], filter: 'isdisabled eq false', orderBy: ['name asc'],
  }), 'Load business units')
  return rows.map((x) => {
    const r = x as unknown as Row
    // A multi-select choice comes back as "v1,v2,…".
    const tags = String(r.cr603_application_tag ?? '').split(',').map((v) => Number(v.trim()))
    return {
      id: str(r, 'businessunitid'), name: str(r, 'name'),
      region: str(r, 'cr603_regionname') || str(r, '_cr603_region_value@OData.Community.Display.V1.FormattedValue'),
      hospital: tags.includes(PLANNING_SYSTEM_TAG),
    }
  })
}

/** cr603_systemtag value marking the departments this app plans against. */
export const TENDER_SYSTEM_TAG = 932100001

/** Department master: only active departments whose System Tag is "Tender". */
export async function listDepartmentMasters(): Promise<DepartmentMaster[]> {
  const rows = unwrap(await getAllRows(Cr603_chklst_departmentsesService, {
    select: ['cr603_chklst_departmentsid', 'cr603_department'],
    filter: `${ACTIVE} and cr603_systemtag eq ${TENDER_SYSTEM_TAG}`,
    orderBy: ['cr603_department asc'],
  }), 'Load departments')
  return rows.map((d: Cr603_chklst_departmentses) => ({ id: d.cr603_chklst_departmentsid, name: d.cr603_department }))
}

/** Loads a project's department → room → equipment tree and its source files. */
export async function loadProjectTree(projectId: string): Promise<ProjectTree> {
  const [deptRows, fileRows] = await Promise.all([
    getAllRows(Tnd_projectdepartmentsService, { filter: `_tnd_project_value eq ${projectId} and ${ACTIVE}`, orderBy: ['tnd_name asc'] }),
    getAllRows(Tnd_sourcefilesService, { filter: `_tnd_project_value eq ${projectId} and ${ACTIVE}`, orderBy: ['tnd_uploaddate desc'] }),
  ])
  const departments = unwrap(deptRows, 'Load departments').map(toProjectDepartment)
  const sourceFiles = unwrap(fileRows, 'Load source files').map(toSourceFile)

  const rooms: Room[] = []
  for (const ids of chunks(departments.map((d) => d.id))) {
    const r = await getAllRows(Tnd_roomsService, { filter: `(${anyOf('_tnd_projectdepartment_value', ids)}) and ${ACTIVE}`, orderBy: ['tnd_roommark asc'] })
    rooms.push(...unwrap(r, 'Load rooms').map(toRoom))
  }

  const lines: EquipmentLine[] = []
  for (const ids of chunks(rooms.map((r) => r.id))) {
    const r = await getAllRows(Tnd_roomequipmentlinesService, { filter: `(${anyOf('_tnd_room_value', ids)}) and ${ACTIVE}`, orderBy: ['tnd_name asc'] })
    lines.push(...unwrap(r, 'Load equipment lines').map(toLine))
  }

  return { departments, rooms, lines, sourceFiles }
}
