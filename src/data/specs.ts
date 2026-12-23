// Equipment Specs: the technical specification library, shared across every project.
import { Tnd_equipmentspecitemsService, Tnd_equipmentspecsService } from '../generated'
import { bind, getAllRows, unwrap } from './repo'
import type { Sheet } from '../lib/xlsx'

type Row = Record<string, unknown>
const str = (r: Row, k: string) => String(r[k] ?? '')
const asRec = <T,>(rec: Row) => rec as unknown as T
/** Empty text is stored as null, so clearing a field really clears it. */
const orNull = (s: string) => s.trim() || null

export interface EquipmentSpec {
  id: string
  name: string
  /** BOQ packages that use it; usually one. */
  packages: string[]
  deviceName: string
  primaryUse: string
  overview: string
  /** Equipment names in the BOQ that use this specification. */
  boqNames: string[]
  itemCount: number
  mandatoryCount: number
  /** Furniture and other simple items that are bought without a technical specification. */
  noSpecNeeded: boolean
}

/** Equipment that still waits for its requirements. */
export const lacksSpec = (s: EquipmentSpec) => s.itemCount === 0 && !s.noSpecNeeded

export interface SpecItem {
  id: string
  section: string
  ref: string
  name: string
  description: string
  classification: string
  range: string
  note: string
  sortOrder: number
}

/** Shown for a specification that no BOQ package uses. */
export const NO_PACKAGE = 'Not in a BOQ package'

export async function listSpecs(): Promise<EquipmentSpec[]> {
  const rows = unwrap(await getAllRows(Tnd_equipmentspecsService, {
    select: ['tnd_equipmentspecid', 'tnd_name', 'tnd_package', 'tnd_devicename', 'tnd_primaryuse', 'tnd_overview', 'tnd_boqnames', 'tnd_itemcount', 'tnd_mandatorycount', 'tnd_nospecneeded'],
    filter: 'statecode eq 0', orderBy: ['tnd_name asc'],
  }), 'Load equipment specifications')
  return rows.map((x) => toSpec(x as unknown as Row))
}

export async function getSpec(id: string): Promise<EquipmentSpec> {
  return toSpec(unwrap(await Tnd_equipmentspecsService.get(id), 'Load specification') as unknown as Row)
}

function toSpec(r: Row): EquipmentSpec {
  return {
    id: str(r, 'tnd_equipmentspecid'), name: str(r, 'tnd_name'), packages: (str(r, 'tnd_package') || NO_PACKAGE).split('/').map((s) => s.trim()).filter(Boolean),
    deviceName: str(r, 'tnd_devicename'), primaryUse: str(r, 'tnd_primaryuse'), overview: str(r, 'tnd_overview'),
    boqNames: str(r, 'tnd_boqnames').split('\n').map((s) => s.trim()).filter(Boolean),
    itemCount: Number(r.tnd_itemcount ?? 0), mandatoryCount: Number(r.tnd_mandatorycount ?? 0),
    noSpecNeeded: r.tnd_nospecneeded === true,
  }
}

export interface SpecInput {
  name: string
  /** One package, or several separated by "/". */
  package: string
  deviceName: string
  primaryUse: string
  overview: string
  /** One BOQ equipment name per line. */
  boqNames: string
  noSpecNeeded: boolean
}

export const DUPLICATE_SPEC_MSG = 'Equipment with this name already exists in Equipment Specs'
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Adds equipment by name only: a simple item such as a chair, or equipment whose specification is written later. */
export const addByName = (name: string, noSpecNeeded: boolean) =>
  saveSpec(undefined, { name, package: '', deviceName: '', primaryUse: '', overview: '', boqNames: '', noSpecNeeded })

/** Creates the specification, or updates it when an id is given. */
export async function saveSpec(id: string | undefined, i: SpecInput): Promise<EquipmentSpec> {
  const rec: Row = {
    tnd_name: i.name.trim(), tnd_package: orNull(i.package), tnd_devicename: orNull(i.deviceName),
    tnd_primaryuse: orNull(i.primaryUse), tnd_overview: orNull(i.overview), tnd_boqnames: orNull(i.boqNames), tnd_nospecneeded: i.noSpecNeeded,
  }
  if (id) unwrap(await Tnd_equipmentspecsService.update(id, asRec(rec)), 'Save specification')
  else id = unwrap(await Tnd_equipmentspecsService.create(asRec({ ...rec, tnd_itemcount: 0, tnd_mandatorycount: 0 })), 'Save specification').tnd_equipmentspecid
  return getSpec(id)
}

export type SpecItemInput = Omit<SpecItem, 'id' | 'sortOrder'>

/**
 * Creates or updates a requirement, then brings the specification's counts in line with its items.
 * A new requirement is numbered last; bySection shows it at the end of its own section.
 */
export async function saveSpecItem(specId: string, id: string | undefined, i: SpecItemInput, current: SpecItem[]) {
  const rec: Row = {
    tnd_name: i.name.trim(), tnd_section: orNull(i.section), tnd_ref: orNull(i.ref), tnd_description: orNull(i.description),
    tnd_classification: i.classification, tnd_acceptablerange: orNull(i.range), tnd_note: orNull(i.note),
  }
  if (id) unwrap(await Tnd_equipmentspecitemsService.update(id, asRec(rec)), 'Save requirement')
  else {
    unwrap(await Tnd_equipmentspecitemsService.create(asRec({
      ...rec, 'tnd_Spec@odata.bind': bind('tnd_equipmentspecs', specId), tnd_sortorder: Math.max(0, ...current.map((x) => x.sortOrder)) + 1,
    })), 'Save requirement')
  }
  const items = await listSpecItems(specId)
  const counts = { itemCount: items.length, mandatoryCount: items.filter(isMandatory).length }
  unwrap(await Tnd_equipmentspecsService.update(specId, asRec({ tnd_itemcount: counts.itemCount, tnd_mandatorycount: counts.mandatoryCount })), 'Update requirement counts')
  return { items, counts }
}

/** The next ref in a section: after 2.6 comes 2.7. Empty when the last ref doesn't end in a number. */
export function nextRef(items: SpecItem[], section: string): string {
  const last = items.filter((i) => i.section === section).at(-1)?.ref.match(/^(.*?)(\d+)$/)
  return last ? last[1] + (Number(last[2]) + 1) : ''
}

export async function listSpecItems(specId: string): Promise<SpecItem[]> {
  const rows = unwrap(await getAllRows(Tnd_equipmentspecitemsService, {
    filter: `_tnd_spec_value eq ${specId} and statecode eq 0`, orderBy: ['tnd_sortorder asc'],
  }), 'Load specification')
  return rows.map((x) => {
    const r = x as unknown as Row
    return {
      id: str(r, 'tnd_equipmentspecitemid'), section: str(r, 'tnd_section'), ref: str(r, 'tnd_ref'), name: str(r, 'tnd_name'),
      description: str(r, 'tnd_description'), classification: str(r, 'tnd_classification'), range: str(r, 'tnd_acceptablerange'), note: str(r, 'tnd_note'), sortOrder: Number(r.tnd_sortorder ?? 0),
    }
  })
}

/** "Mandatory", and conditional forms such as "Mandatory if supplied". */
export const isMandatory = (i: SpecItem) => i.classification.toLowerCase().startsWith('mandatory')

/** Items under their section heading; sections keep the order they first appear in. */
export function bySection(items: SpecItem[]): { section: string; items: SpecItem[] }[] {
  const out = new Map<string, SpecItem[]>()
  for (const i of items) {
    const g = out.get(i.section)
    if (g) g.push(i)
    else out.set(i.section, [i])
  }
  return [...out].map(([section, list]) => ({ section, items: list }))
}

export function specSheet(spec: EquipmentSpec, items: SpecItem[]): Sheet {
  return {
    name: 'Specification',
    columns: [
      { header: 'Equipment', width: 28 }, { header: 'Section', width: 28 }, { header: 'Ref', width: 7 }, { header: 'Item', width: 28 },
      { header: 'Description', width: 70 }, { header: 'Classification', width: 14 }, { header: 'Minimum / Acceptable Range', width: 42 }, { header: 'Tender Note', width: 20 },
    ],
    rows: bySection(items).flatMap((g) => g.items).map((i) => [spec.name, i.section, i.ref, i.name, i.description, i.classification, i.range, i.note]),
  }
}
