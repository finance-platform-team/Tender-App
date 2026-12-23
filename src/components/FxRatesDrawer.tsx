import { useState, type FormEvent } from 'react'
import { ArrowRight, Coins, Plus, X } from 'lucide-react'
import { Currency, today } from '../data/choices'
import { addRate, fxRateError, removeRate, type FxRate } from '../data/fxRates'
import { ChoiceSelect, Field } from './form'
import { Drawer, EmptyState, StatusPill } from './ui'

const USD = '932100001', EGP = '932100000'

/** Exchange rates the Budget converts prices with. The latest rate per pair is the one in use. */
export function FxRatesDrawer({ open, rates, canEdit, onClose, onChange }: {
  open: boolean; rates: FxRate[]; canEdit: boolean; onClose: () => void; onChange: (update: (l: FxRate[]) => FxRate[]) => void
}) {
  const [f, setF] = useState({ from: USD, to: EGP, rate: '', date: today() })
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }

  const active = rates.filter((r) => !r.removedOn)
    .sort((a, b) => b.rateDate.localeCompare(a.rateDate) || b.createdOn.localeCompare(a.createdOn))
  const pair = (r: FxRate) => [r.from, r.to].sort().join('|')
  const inUse = new Set<string>()
  const seen = new Set<string>()
  for (const r of active) if (!seen.has(pair(r))) { seen.add(pair(r)); inUse.add(r.id) }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const input = { from: Number(f.from), to: Number(f.to), rate: Number(f.rate), rateDate: f.date }
    const bad = fxRateError(input)
    if (bad) { setErr(bad); return }
    setBusy('add')
    try {
      const saved = await addRate(input)
      onChange((l) => [saved, ...l])
      set('rate', '')
    } catch (ex) { setErr((ex as Error).message) } finally { setBusy(undefined) }
  }
  const remove = async (r: FxRate) => {
    setBusy(r.id); setErr(undefined)
    try {
      const at = await removeRate(r.id)
      onChange((l) => l.map((x) => (x.id === r.id ? { ...x, removedOn: at } : x)))
    } catch (ex) { setErr((ex as Error).message) } finally { setBusy(undefined) }
  }

  return (
    <Drawer open={open} title="Exchange Rates" icon={<Coins />} onClose={() => { if (!busy) onClose() }}
      footer={<button className="btn" type="button" onClick={onClose} disabled={!!busy}>Close</button>}>
      <div className="form-grid">
        <p className="page-sub" style={{ margin: 0 }}>
          Budget uses the latest rate to convert a price into the project's currency. One rate works in both directions. Projects marked Done keep the rate they were frozen with.
        </p>
        {canEdit ? (
          <form className="form-grid" onSubmit={submit} noValidate>
            <div className="form-row">
              <Field label="From" required><ChoiceSelect value={f.from} onChange={(v) => set('from', v)} map={Currency} /></Field>
              <Field label="To" required><ChoiceSelect value={f.to} onChange={(v) => set('to', v)} map={Currency} /></Field>
            </div>
            <div className="form-row">
              <Field label="Rate" required hint={f.from && f.to ? `1 ${Currency[Number(f.from)]} = ${f.rate || '?'} ${Currency[Number(f.to)]}` : undefined}>
                <input className="input" type="number" min={0} step="any" value={f.rate} onChange={(e) => set('rate', e.target.value)} />
              </Field>
              <Field label="Rate Date" required><input className="input" type="date" max={today()} value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
            </div>
            <button className="btn btn-primary" type="submit" disabled={!!busy} style={{ justifySelf: 'start' }}><Plus /> {busy === 'add' ? 'Saving…' : 'Add Rate'}</button>
          </form>
        ) : <div className="field-hint">Supply Chain and Commercial Officers enter the rates.</div>}
        {err && <div className="form-error" role="alert">{err}</div>}

        {active.length === 0 ? (
          <EmptyState icon={<Coins />} title="No exchange rates yet">Prices in another currency than the project's stay out of its Budget until a rate is added.</EmptyState>
        ) : (
          <div className="table-scroll">
            <table className="data static">
              <thead><tr><th>Currencies</th><th className="r">Rate</th><th>Date</th><th /></tr></thead>
              <tbody>
                {active.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{Currency[r.from]} <ArrowRight size={12} /> {Currency[r.to]}</td>
                    <td className="r">{r.rate.toLocaleString('en-US', { maximumFractionDigits: 6 })}</td>
                    <td className="nowrap">{r.rateDate} {inUse.has(r.id) && <StatusPill tone="ok">In use</StatusPill>}</td>
                    <td className="r">
                      {canEdit && <button type="button" className="btn btn-ghost icon-btn" onClick={() => void remove(r)} disabled={!!busy}
                        aria-label={`Remove ${Currency[r.from]} to ${Currency[r.to]} rate of ${r.rateDate}`} title="Remove this rate"><X /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Drawer>
  )
}
