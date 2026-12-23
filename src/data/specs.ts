// Equipment Specs: the technical specification library, shared across every project.
import { Tnd_equipmentspecitemsService, Tnd_equipmentspecsService } from '../generated'
import { unwrap } from './repo'
import type { Sheet } from '../lib/xlsx'

type Row = Record<string, unknown>
const str = (r: Row, k: string) => String(r[k] ?? '')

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
}

export interface SpecItem {
  id: string
  section: string
  ref: string
  name: string
  description: string
  classification: string
  range: string
  note: string
}

/** Shown for a specification that no BOQ package uses. */
export const NO_PACKAGE = 'Not in a BOQ package'

export async function listSpecs(): Promise<EquipmentSpec[]> {
  const rows = unwrap(await Tnd_equipmentspecsService.getAll({
    select: ['tnd_equipmentspecid', 'tnd_name', 'tnd_package', 'tnd_devicename', 'tnd_primaryuse', 'tnd_overview', 'tnd_boqnames', 'tnd_itemcount', 'tnd_mandatorycount'],
    filter: 'statecode eq 0', orderBy: ['tnd_name asc'],
  }), 'Load equipment specifications')
  return rows.map((x) => {
    const r = x as unknown as Row
    return {
      id: str(r, 'tnd_equipmentspecid'), name: str(r, 'tnd_name'), packages: (str(r, 'tnd_package') || NO_PACKAGE).split(' / '),
      deviceName: str(r, 'tnd_devicename'), primaryUse: str(r, 'tnd_primaryuse'), overview: str(r, 'tnd_overview'),
      boqNames: str(r, 'tnd_boqnames').split('\n').map((s) => s.trim()).filter(Boolean),
      itemCount: Number(r.tnd_itemcount ?? 0), mandatoryCount: Number(r.tnd_mandatorycount ?? 0),
    }
  })
}

export async function listSpecItems(specId: string): Promise<SpecItem[]> {
  const rows = unwrap(await Tnd_equipmentspecitemsService.getAll({
    filter: `_tnd_spec_value eq ${specId} and statecode eq 0`, orderBy: ['tnd_sortorder asc'],
  }), 'Load specification')
  return rows.map((x) => {
    const r = x as unknown as Row
    return {
      id: str(r, 'tnd_equipmentspecitemid'), section: str(r, 'tnd_section'), ref: str(r, 'tnd_ref'), name: str(r, 'tnd_name'),
      description: str(r, 'tnd_description'), classification: str(r, 'tnd_classification'), range: str(r, 'tnd_acceptablerange'), note: str(r, 'tnd_note'),
    }
  })
}

/** "Mandatory", and conditional forms such as "Mandatory if supplied". */
export const isMandatory = (i: SpecItem) => i.classification.toLowerCase().startsWith('mandatory')

/** Consecutive items under the same section heading, in the order of the specification. */
export function bySection(items: SpecItem[]): { section: string; items: SpecItem[] }[] {
  const out: { section: string; items: SpecItem[] }[] = []
  for (const i of items) {
    const last = out[out.length - 1]
    if (last && last.section === i.section) last.items.push(i)
    else out.push({ section: i.section, items: [i] })
  }
  return out
}

export function specSheet(spec: EquipmentSpec, items: SpecItem[]): Sheet {
  return {
    name: 'Specification',
    columns: [
      { header: 'Equipment', width: 28 }, { header: 'Section', width: 28 }, { header: 'Ref', width: 7 }, { header: 'Item', width: 28 },
      { header: 'Description', width: 70 }, { header: 'Classification', width: 14 }, { header: 'Minimum / Acceptable Range', width: 42 }, { header: 'Tender Note', width: 20 },
    ],
    rows: items.map((i) => [spec.name, i.section, i.ref, i.name, i.description, i.classification, i.range, i.note]),
  }
}
