// FR-09 (#84139): validate an approved price list CSV, then import only the rows that pass.
import { Currency, PRICE_STATUS, SOURCE, today } from './choices'
import { FUTURE_PRICE_MSG, createPrice, type PriceInput, type PriceRecord } from './prices'
import type { Reference } from './workspace'

export const IMPORT_COLUMNS = [
  'Equipment Name', 'Department', 'Supplier', 'Currency', 'Unit Price', 'Price Date', 'Source Reference', 'Approval Status',
  'Manufacturer', 'Model', 'Shipping %', 'Customs %', 'Installation %', 'VAT %',
] as const

export const TEMPLATE_CSV = `${IMPORT_COLUMNS.join(',')}\nVentilator,ICU,Medica Supplies,EGP,42000,2026-03-15,PO-2026-118,Approved,Dräger,Savina 300,5,3,2,14\n`

/** Minimal RFC 4180 CSV parser (quoted fields, "" escapes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

export interface ImportRow {
  line: number
  equipment: string
  supplier: string
  priceDate: string
  errors: string[]
  input?: PriceInput
}

const CURRENCY_BY_CODE = new Map(Object.entries(Currency).map(([v, code]) => [code.toUpperCase(), Number(v)]))
const pct = (v: string) => (v.trim() === '' ? 0 : Number(v))

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/**
 * Validates every row (AC-02..AC-05). Equipment Name is matched to the governed reference;
 * Department is needed only when the same equipment name is governed in more than one department.
 */
export function validateRows(
  rows: string[][], refs: Reference[], deptName: (id: string) => string, existing: PriceRecord[],
): { rows: ImportRow[]; headerError?: string } {
  if (!rows.length) return { rows: [], headerError: 'The file is empty' }
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.indexOf(name.toLowerCase())
  const required = ['Equipment Name', 'Supplier', 'Currency', 'Unit Price', 'Price Date', 'Approval Status']
  const missing = required.filter((n) => col(n) < 0)
  if (missing.length) return { rows: [], headerError: `Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` }

  const seen = new Set<string>()
  const existingKeys = new Set(existing.map((p) => `${p.refId}|${p.supplier.trim().toLowerCase()}|${p.priceDate}`))
  return {
    rows: rows.slice(1).map((cells, i) => {
      const get = (n: string) => (col(n) >= 0 ? (cells[col(n)] ?? '').trim() : '')
      const equipment = get('Equipment Name')
      const supplier = get('Supplier')
      const priceDate = get('Price Date')
      const errors: string[] = []

      if (!equipment) errors.push('Equipment Name is required')
      if (!supplier) errors.push('Supplier is required')

      const currency = CURRENCY_BY_CODE.get(get('Currency').toUpperCase())
      if (currency == null) errors.push('Unsupported currency') // AC-02

      const unitPrice = Number(get('Unit Price').replace(/,/g, ''))
      if (!get('Unit Price') || !Number.isFinite(unitPrice) || unitPrice <= 0) errors.push('Unit Price must be a number greater than 0')

      if (!validDate(priceDate)) errors.push('Date must be in YYYY-MM-DD format') // AC-03
      else if (priceDate > today()) errors.push(FUTURE_PRICE_MSG)

      if (get('Approval Status').toLowerCase() !== 'approved') errors.push('Only Approved prices can be imported') // AC-05

      const pcts = ['Shipping %', 'Customs %', 'Installation %', 'VAT %'].map((n) => pct(get(n)))
      if (pcts.some((p) => !Number.isFinite(p) || p < 0)) errors.push('Cost component % must be a number of 0 or more')

      // Match the governed reference.
      let ref: Reference | undefined
      if (equipment) {
        const dept = get('Department').toLowerCase()
        const byName = refs.filter((r) => r.name.trim().toLowerCase() === equipment.toLowerCase())
        const matches = dept ? byName.filter((r) => deptName(r.departmentId).toLowerCase() === dept) : byName
        if (!matches.length) errors.push(dept ? `"${equipment}" is not governed for department ${get('Department')}` : `"${equipment}" is not in Department Equipment Reference`)
        else if (matches.length > 1) errors.push(`"${equipment}" is governed in several departments — add a Department value`)
        else ref = matches[0]
      }

      // AC-04: same Equipment Name + Supplier + Price Date — the later row is the duplicate.
      const key = `${equipment.toLowerCase()}|${get('Department').toLowerCase()}|${supplier.toLowerCase()}|${priceDate}`
      if (equipment && supplier && seen.has(key)) errors.push('Duplicate row (same Equipment Name, Supplier and Price Date)')
      seen.add(key)
      if (ref && existingKeys.has(`${ref.id}|${supplier.toLowerCase()}|${priceDate}`)) errors.push('Already in Price Master (same equipment, supplier and date)')

      let input: PriceInput | undefined
      if (!errors.length && ref && currency != null) {
        const share = (p: number) => Math.round(unitPrice * p) / 100
        input = {
          refId: ref.id, refCode: ref.refCode, sourceType: SOURCE.PurchaseOrder, currency, unitPrice, priceDate,
          sourceReference: get('Source Reference') || 'Bulk import', supplier, brand: get('Manufacturer') || ref.brand, model: get('Model') || ref.model,
          shipping: share(pcts[0]), customs: share(pcts[1]), installation: share(pcts[2]), vat: share(pcts[3]),
          status: PRICE_STATUS.Approved,
        }
      }
      return { line: i + 2, equipment, supplier, priceDate, errors, input }
    }),
  }
}

/** AC-01 / AC-06: imports the valid rows one by one; a row that fails on save is reported, not lost silently. */
export async function importValidRows(
  rows: ImportRow[], onProgress?: (done: number, total: number) => void,
): Promise<{ imported: PriceRecord[]; failed: { line: number; error: string }[] }> {
  const valid = rows.filter((r) => r.input)
  const imported: PriceRecord[] = []
  const failed: { line: number; error: string }[] = []
  for (const [n, r] of valid.entries()) {
    try { imported.push(await createPrice(r.input!)) } catch (e) { failed.push({ line: r.line, error: (e as Error).message }) }
    onProgress?.(n + 1, valid.length)
  }
  return { imported, failed }
}
