// Currency exchange rates. SRS 6.4: a price in another currency than the project's budget is converted with a
// recorded rate, never guessed. The rate names both currencies, so a USD→EGP rate can't be used for a SAR project.
import { Tnd_fxratesService } from '../generated'
import { Currency, toChoice, today } from './choices'
import { getAllRows, unwrap } from './repo'

type Row = Record<string, unknown>
const asRec = <T,>(rec: Row) => rec as unknown as T

export interface FxRate {
  id: string
  from: number
  to: number
  /** 1 `from` = `rate` `to`. */
  rate: number
  rateDate: string
  createdOn: string
  /** Set when the rate was removed: budgets frozen before that moment still use it. */
  removedOn?: string
}

/** Every rate, removed ones included, because a frozen budget may still depend on them. */
export async function listRates(): Promise<FxRate[]> {
  const rows = unwrap(await getAllRows(Tnd_fxratesService, { orderBy: ['tnd_ratedate desc'] }), 'Load exchange rates')
  return rows.map((x) => {
    const r = x as unknown as Row
    return {
      id: String(r.tnd_fxrateid), from: toChoice(r.tnd_fromcurrency) ?? 0, to: toChoice(r.tnd_tocurrency) ?? 0, rate: Number(r.tnd_rate ?? 0),
      rateDate: String(r.tnd_ratedate ?? '').slice(0, 10), createdOn: String(r.createdon ?? ''),
      removedOn: toChoice(r.statecode) === 1 ? String(r.modifiedon ?? '') : undefined,
    }
  })
}

export interface FxRateInput { from: number; to: number; rate: number; rateDate: string }

export function fxRateError(i: FxRateInput): string | undefined {
  if (!i.from || !i.to) return 'Select both currencies'
  if (i.from === i.to) return 'Select two different currencies'
  if (!(i.rate > 0)) return 'Enter a Rate greater than 0'
  if (!i.rateDate) return 'Enter the Rate Date'
  if (i.rateDate > today()) return "Rate Date can't be in the future"
}

export async function addRate(i: FxRateInput): Promise<FxRate> {
  const bad = fxRateError(i)
  if (bad) throw new Error(bad)
  const r = unwrap(await Tnd_fxratesService.create(asRec({
    tnd_name: `${Currency[i.from]} to ${Currency[i.to]} · ${i.rateDate}`, tnd_fromcurrency: i.from, tnd_tocurrency: i.to, tnd_rate: i.rate, tnd_ratedate: i.rateDate,
  })), 'Save exchange rate')
  return { ...i, id: r.tnd_fxrateid, createdOn: new Date().toISOString() }
}

/** Takes a wrong rate out of use. The record is kept, never deleted. */
export async function removeRate(id: string): Promise<string> {
  unwrap(await Tnd_fxratesService.update(id, asRec({ statecode: 1, statuscode: 2 })), 'Remove exchange rate')
  return new Date().toISOString()
}

/**
 * What to multiply a `from` amount by to get `to`: the latest rate between the two, entered in either direction.
 * With a lockDate (project marked Done) the rates in use at that moment stay in force.
 */
export function rateFor(rates: FxRate[], from: number, to: number, lockDate?: string): number | undefined {
  const lock = lockDate ? Date.parse(lockDate) : Infinity
  let best: FxRate | undefined
  for (const r of rates) {
    if (!((r.from === from && r.to === to) || (r.from === to && r.to === from)) || !(r.rate > 0)) continue
    if (lockDate && !(Date.parse(r.createdOn) <= lock)) continue
    if (r.removedOn && !(Date.parse(r.removedOn) > lock)) continue
    if (!best || r.rateDate > best.rateDate || (r.rateDate === best.rateDate && r.createdOn > best.createdOn)) best = r
  }
  return best && (best.from === from ? best.rate : 1 / best.rate)
}
