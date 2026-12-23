// Budget: FR-10 (#81274). Required Total = Required Qty × latest approved Landed Unit Cost, per line.
import { Currency, PriceSourceType, activeLock, label } from './choices'
import { rateFor, type FxRate } from './fxRates'
import { priceForLine, type PriceRecord } from './prices'
import { deptTitle, type Project, type ProjectTree } from './types'

export type DataStatus = 'Priced' | 'Missing approved price' | 'No FX rate' | 'No budget currency'

export interface BudgetLine {
  id: string
  department: string
  room: string
  equipment: string
  refCode: string
  manual: boolean
  standardizedQty: number
  requiredQty: number
  /** Landed Unit Cost in the project's budget currency. */
  unitCost?: number
  requiredTotal?: number
  standardTotal?: number
  costVariance?: number
  priceSource: string
  status: DataStatus
}

export interface Budget {
  currency?: number
  /** Set when the project is Done: only prices approved up to this moment are used. */
  priceLockDate?: string
  lines: BudgetLine[]
  requiredTotal: number
  standardTotal: number
  costVariance: number
  priced: number
  exceptions: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Builds the budget from the live project tree (so Workspace edits show immediately, NFR-05).
 * Lines without an approved price (a manual line uses its own manual-line price) are listed as exceptions and
 * excluded from the totals. A price in another currency is converted with the latest recorded rate between the two currencies, never guessed.
 */
export function buildBudget(project: Project, tree: ProjectTree, prices: PriceRecord[], refCodes: Map<string, string>, rates: FxRate[]): Budget {
  const currency = project.budgetCurrency
  const roomById = new Map(tree.rooms.map((r) => [r.id, r]))
  const deptById = new Map(tree.departments.map((d) => [d.id, d]))
  const lines: BudgetLine[] = []

  for (const l of tree.lines) {
    if (l.isRemoved) continue
    const room = roomById.get(l.roomId)
    const dept = room ? deptById.get(room.projectDepartmentId) : undefined
    const price = priceForLine(prices, l, activeLock(project))
    const line: BudgetLine = {
      id: l.id,
      department: dept ? `${deptTitle(dept)}${dept.floor ? ` · ${dept.floor}` : ''}` : '—',
      room: room?.roomMark ?? '—',
      equipment: l.name,
      refCode: l.refId ? refCodes.get(l.refId) ?? '' : '',
      manual: !l.refId,
      standardizedQty: l.refId ? l.standardizedQty : 0,
      requiredQty: l.requiredQty,
      priceSource: '',
      status: 'Missing approved price',
    }
    // Without a budget currency, prices in different currencies would be added together.
    if (currency == null) line.status = 'No budget currency'
    else if (price) {
      line.priceSource = [label(PriceSourceType, price.sourceType), price.supplier, price.sourceReference, price.priceDate].filter(Boolean).join(' · ')
      const sameCurrency = price.currency == null || price.currency === currency
      const rate = sameCurrency ? 1 : rateFor(rates, price.currency!, currency, activeLock(project))
      if (rate) {
        const unit = round2(price.landed * rate)
        line.unitCost = unit
        line.requiredTotal = round2(unit * l.requiredQty)
        if (!line.manual) {
          line.standardTotal = round2(unit * l.standardizedQty)
          line.costVariance = round2(unit * (l.requiredQty - l.standardizedQty)) // AC-03
        }
        line.status = 'Priced'
        if (!sameCurrency) line.priceSource += ` · ${Currency[price.currency!]} × ${Number(rate.toPrecision(6))}`
      } else {
        line.status = 'No FX rate'
        line.priceSource += ` · ${Currency[price.currency!] ?? ''} price, no FX rate to ${Currency[currency!] ?? 'budget currency'}`
      }
    }
    lines.push(line)
  }

  lines.sort((a, b) => a.department.localeCompare(b.department) || a.room.localeCompare(b.room, undefined, { numeric: true }) || a.equipment.localeCompare(b.equipment))
  const priced = lines.filter((l) => l.status === 'Priced')
  return {
    currency,
    priceLockDate: activeLock(project),
    lines,
    requiredTotal: round2(priced.reduce((s, l) => s + (l.requiredTotal ?? 0), 0)),
    standardTotal: round2(priced.reduce((s, l) => s + (l.standardTotal ?? 0), 0)),
    costVariance: round2(priced.reduce((s, l) => s + (l.costVariance ?? 0), 0)),
    priced: priced.length,
    exceptions: lines.length - priced.length,
  }
}
