// FR-13 (#84141): BOQ reports built from the live project tree, so preview and export always match current state.
import { deptTitle, type Project, type ProjectTree } from './types'
import type { Budget } from './budget'
import { mepForLine, type Mep } from './workspace'
import { approvalLabel, Currency, EquipmentType, Essentiality, QuantityBasis, label } from './choices'
import type { Cell, Sheet } from '../lib/xlsx'

export type ReportType = 'boq' | 'specs' | 'requirements' | 'summary'
export type PricingView = 'room' | 'item'

export const REPORT_TYPES: { id: ReportType; label: string; file: string }[] = [
  { id: 'boq', label: 'BOQ', file: 'BOQ' },
  { id: 'specs', label: 'BOQ + Specs', file: 'BOQ_Specs' },
  { id: 'requirements', label: 'BOQ + Specs + Equipment Requirements', file: 'BOQ_Specs_Requirements' },
  { id: 'summary', label: 'Project BOQ & Tender Summary', file: 'Tender_Summary' },
]

export interface Column { header: string; width?: number; money?: boolean; num?: boolean }
/** A preview row; `kind` marks group headings and subtotals (bold in preview and export). */
/** `meta` rows are label/value pairs above the lines (e.g. the Design Intake row, #81267 AC-03). */
export interface ReportRow { cells: Cell[]; kind?: 'group' | 'subtotal' | 'meta' }
export interface Report { type: ReportType; title: string; columns: Column[]; rows: ReportRow[]; footer: Cell[][]; note?: string }

interface Ctx { project: Project; tree: ProjectTree; budget?: Budget; meps: Map<string, Mep>; refCodes: Map<string, string> }

const dash = (v: unknown) => (v === undefined || v === null || v === '' ? '' : v) as Cell

/** Active lines in tree order: department → room → line, with their location. */
function placed(tree: ProjectTree) {
  const roomsByDept = new Map<string, ProjectTree['rooms']>()
  for (const r of tree.rooms) roomsByDept.set(r.projectDepartmentId, [...(roomsByDept.get(r.projectDepartmentId) ?? []), r])
  const linesByRoom = new Map<string, ProjectTree['lines']>()
  for (const l of tree.lines) if (!l.isRemoved) linesByRoom.set(l.roomId, [...(linesByRoom.get(l.roomId) ?? []), l])
  const out = []
  for (const d of [...tree.departments].sort((a, b) => deptTitle(a).localeCompare(deptTitle(b)) || a.floor.localeCompare(b.floor))) {
    for (const r of [...(roomsByDept.get(d.id) ?? [])].sort((a, b) => a.roomMark.localeCompare(b.roomMark))) {
      for (const l of linesByRoom.get(r.id) ?? []) out.push({ d, r, l })
    }
  }
  return out
}

const BASE: Column[] = [
  { header: 'Department', width: 22 }, { header: 'Floor', width: 8 }, { header: 'Room', width: 14 }, { header: 'Beds', width: 7, num: true },
  { header: 'Ref ID', width: 10 }, { header: 'Equipment', width: 30 }, { header: 'Quantity Basis', width: 16 },
  { header: 'Standardized Qty', width: 12, num: true }, { header: 'Required Qty', width: 12, num: true },
]
const SPECS: Column[] = [{ header: 'Equipment Type', width: 16 }, { header: 'Essentiality', width: 12 }, { header: 'Brand', width: 16 }, { header: 'Model', width: 16 }, { header: 'Source', width: 18 }]
const MEP: Column[] = [
  { header: 'Power Supply', width: 14 }, { header: 'Power Consumption', width: 14 }, { header: 'Data Points', width: 9, num: true },
  { header: 'Hot Water', width: 10 }, { header: 'Cold Water', width: 10 }, { header: 'Treatment Water', width: 12 }, { header: 'O2', width: 8 },
  { header: 'Medical Air', width: 10 }, { header: 'Scavenging', width: 10 }, { header: 'Drain', width: 8 }, { header: 'MEP Notes', width: 30 },
]

export function buildReport(type: ReportType, view: PricingView, c: Ctx): Report {
  const title = REPORT_TYPES.find((t) => t.id === type)!.label
  const lines = placed(c.tree)
  // BOQ: just where each item goes and how many.
  if (type === 'boq') {
    const columns: Column[] = [
      { header: 'Department', width: 22 }, { header: 'Floor', width: 8 }, { header: 'Room', width: 14 },
      { header: 'Equipment', width: 30 }, { header: 'Required Qty', width: 12, num: true },
    ]
    const rows: ReportRow[] = lines.map(({ d, r, l }) => ({ cells: [deptTitle(d), dash(d.floor), r.roomMark, l.name, l.requiredQty] }))
    const req = lines.reduce((s, x) => s + x.l.requiredQty, 0)
    return { type, title, columns, rows, footer: [['Total', null, null, `${lines.length} line(s)`, req]] }
  }
  if (type !== 'summary') {
    const columns = [...BASE, ...SPECS, ...(type === 'requirements' ? MEP : [])]
    let noMep = 0
    const rows: ReportRow[] = lines.map(({ d, r, l }) => {
      const cells: Cell[] = [
        deptTitle(d), dash(d.floor), r.roomMark, r.beds, l.refId ? c.refCodes.get(l.refId) ?? '' : 'Manual', l.name,
        `${l.factor} ${label(QuantityBasis, l.quantityBasis)}`.trim(), l.refId ? l.standardizedQty : null, l.requiredQty,
      ]
      cells.push(dash(label(EquipmentType, l.equipmentType)), dash(label(Essentiality, l.essentiality)), dash(l.brand), dash(l.model), l.refId ? 'Governed standard' : 'Manual line')
      if (type === 'requirements') {
        const m = mepForLine(c.meps, l)
        if (!m) { noMep++; cells.push('No mapped MEP record', ...Array(MEP.length - 1).fill('')) }
        else cells.push(dash(m.powerSupply), dash(m.powerConsumption), m.dataPoints ?? '', dash(m.hotWater), dash(m.coldWater), dash(m.treatmentWater), dash(m.o2), dash(m.medicalAir), dash(m.scavenging), dash(m.drain), dash(m.notes))
      }
      return { cells }
    })
    const req = lines.reduce((s, x) => s + x.l.requiredQty, 0)
    const std = lines.reduce((s, x) => s + (x.l.refId ? x.l.standardizedQty : 0), 0)
    const footer: Cell[][] = [['Total', null, null, null, null, `${lines.length} line(s)`, null, std, req, ...Array(columns.length - BASE.length).fill(null)]]
    return { type, title, columns, rows, footer, note: type === 'requirements' && noMep ? `${noMep} line(s) have no mapped MEP record` : undefined }
  }

  // Project BOQ & Tender Summary: priced view, per room or per item.
  const cur = Currency[c.budget?.currency ?? -1] ?? ''
  const byId = new Map((c.budget?.lines ?? []).map((b) => [b.id, b]))
  const excluded = (c.budget?.lines ?? []).filter((b) => b.status !== 'Priced').length
  const total = c.budget?.requiredTotal ?? 0
  const note = excluded ? `${excluded} line(s) without an approved price are excluded from totals` : undefined
  // #81267 AC-03: the project's Design Intake status heads the tender summary.
  const p = c.project
  const files = c.tree.sourceFiles.length
  const meta: ReportRow[] = [
    { kind: 'meta', cells: ['Project Setup', [approvalLabel(p.approvalStatus), p.designRevision ? `Design Revision ${p.designRevision}` : 'No design revision', `${files} source file${files === 1 ? '' : 's'}`].join(' · ')] },
  ]

  if (view === 'room') {
    const columns: Column[] = [
      { header: 'Department / Room', width: 26 }, { header: 'Ref ID', width: 10 }, { header: 'Equipment', width: 30 }, { header: 'Required Qty', width: 12, num: true },
      { header: cur ? `Landed Unit Cost (${cur})` : 'Landed Unit Cost', width: 18, money: true }, { header: 'Required Total', width: 18, money: true }, { header: 'Data Status', width: 22 },
    ]
    const rows: ReportRow[] = [...meta]
    let roomId = ''
    let sub = 0
    const flush = (name: string) => { rows.push({ kind: 'subtotal', cells: [`Subtotal ${name}`, null, null, null, null, sub, null] }); sub = 0 }
    let lastName = ''
    for (const { d, r, l } of lines) {
      if (r.id !== roomId) {
        if (roomId) flush(lastName)
        roomId = r.id
        lastName = r.roomMark
        rows.push({ kind: 'group', cells: [`${deptTitle(d)}${d.floor ? ` · Floor ${d.floor}` : ''} · ${r.roomMark}`, null, null, null, null, null, null] })
      }
      const b = byId.get(l.id)
      if (b?.requiredTotal != null && b.status === 'Priced') sub += b.requiredTotal
      rows.push({ cells: ['', l.refId ? c.refCodes.get(l.refId) ?? '' : 'Manual', l.name, l.requiredQty, b?.status === 'Priced' ? b.unitCost ?? null : null, b?.status === 'Priced' ? b.requiredTotal ?? null : null, b?.status ?? 'Missing approved price'] })
    }
    if (roomId) flush(lastName)
    return { type, title: `${title} · Price-per-Room`, columns, rows, footer: [['Total (priced lines)', null, null, null, null, total, null]], note }
  }

  // Price-per-Item: one row per governed item (or manual line name) summed across rooms.
  const columns: Column[] = [
    { header: 'Ref ID', width: 10 }, { header: 'Equipment', width: 30 }, { header: 'Rooms', width: 8, num: true }, { header: 'Required Qty', width: 12, num: true },
    { header: cur ? `Landed Unit Cost (${cur})` : 'Landed Unit Cost', width: 18, money: true }, { header: 'Required Total', width: 18, money: true }, { header: 'Data Status', width: 22 },
  ]
  const items = new Map<string, { ref: string; name: string; rooms: Set<string>; qty: number; unit?: number; total: number; priced: boolean; status: string }>()
  for (const { r, l } of lines) {
    const key = l.refId ? `ref:${l.refId}` : `manual:${l.name.trim().toLowerCase()}`
    const b = byId.get(l.id)
    const it = items.get(key) ?? { ref: l.refId ? c.refCodes.get(l.refId) ?? '' : 'Manual', name: l.name, rooms: new Set<string>(), qty: 0, total: 0, priced: true, status: 'Priced' }
    it.rooms.add(r.id)
    it.qty += l.requiredQty
    if (b?.status === 'Priced') { it.unit = b.unitCost; it.total += b.requiredTotal ?? 0 } else { it.priced = false; it.status = b?.status ?? 'Missing approved price' }
    items.set(key, it)
  }
  const rows: ReportRow[] = [...meta, ...[...items.values()].sort((a, b) => a.name.localeCompare(b.name)).map((it) => ({
    cells: [it.ref, it.name, it.rooms.size, it.qty, it.priced ? it.unit ?? null : null, it.priced ? it.total : null, it.status],
  }))]
  return { type, title: `${title} · Price-per-Item`, columns, rows, footer: [['Total (priced lines)', null, null, null, null, total, null]], note }
}

export function reportSheet(r: Report): Sheet {
  return { name: REPORT_TYPES.find((t) => t.id === r.type)!.file.replace(/_/g, ' ').slice(0, 31), columns: r.columns.map(({ header, width, money }) => ({ header, width, money })), rows: r.rows.map((x) => x.cells), footer: r.footer }
}

export const reportFileName = (project: Project, type: ReportType) => `${project.name}_${REPORT_TYPES.find((t) => t.id === type)!.file}.xlsx`
