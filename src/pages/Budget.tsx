// Budget: FR-10 (#81274) View and Export Budget Estimate.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, Calculator, Download, Hospital, Lock, Plus, Search, TrendingUp, Wallet } from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { Currency, PRICE_STATUS, activeLock } from '../data/choices'
import { listPrices, type PriceRecord } from '../data/prices'
import { listAllReferences } from '../data/reference'
import { buildBudget, type BudgetLine } from '../data/budget'
import { listRates, type FxRate } from '../data/fxRates'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import type { PageId } from '../screens'
import { EmptyState, StatusPill } from '../components/ui'

type Filter = 'all' | 'priced' | 'exceptions'
const fmt = (n: number | undefined, cur?: number) =>
  n == null ? '—' : `${cur != null ? `${Currency[cur] ?? ''} ` : ''}${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
const signed = (n: number | undefined, cur?: number) => (n == null ? '—' : `${n > 0 ? '+' : ''}${fmt(n, cur)}`)

export function Budget({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { project, tree, treeLoading } = useProjects()
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [rates, setRates] = useState<FxRate[]>([])
  const [refCodes, setRefCodes] = useState<Map<string, string>>(new Map())
  const [loadErr, setLoadErr] = useState<string>()
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([listPrices(), listAllReferences(), listRates()])
      .then(([p, r, x]) => { if (alive) { setRates(x); setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)); setRefCodes(new Map(r.map((x) => [x.id, x.refCode]))) } })
      .catch((e) => { if (alive) setLoadErr((e as Error).message) })
    return () => { alive = false }
  }, [])

  const budget = useMemo(() => (project && prices ? buildBudget(project, tree, prices, refCodes, rates) : undefined), [project, tree, prices, refCodes, rates])

  if (!project) {
    return (
      <div className="page">
        <h1 className="page-title">Budget</h1>
        <section className="table-card">
          <EmptyState icon={<Hospital />} title="No project selected" action={<button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}>
            Create or select a project to see its budget estimate.
          </EmptyState>
        </section>
      </div>
    )
  }

  const cur = budget?.currency
  const lock = activeLock(project)
  const needle = q.trim().toLowerCase()
  const rows = (budget?.lines ?? [])
    .filter((l) => filter === 'all' || (filter === 'priced' ? l.status === 'Priced' : l.status !== 'Priced'))
    .filter((l) => !needle || [l.department, l.room, l.equipment, l.refCode, l.priceSource].some((s) => s.toLowerCase().includes(needle)))

  const exportBudget = () => {
    if (!budget) return
    const money = (n?: number) => (n == null ? null : n)
    const blob = buildXlsx([{
      name: 'Budget Estimate',
      columns: [
        { header: 'Department', width: 22 }, { header: 'Room', width: 14 }, { header: 'Equipment', width: 30 }, { header: 'Ref ID', width: 11 },
        { header: 'Standardized Qty', width: 12 }, { header: 'Required Qty', width: 12 },
        { header: `Landed Unit Cost (${Currency[cur!] ?? ''})`, width: 18, money: true }, { header: 'Required Total', width: 18, money: true },
        { header: 'Cost Variance', width: 16, money: true }, { header: 'Price Source', width: 48 }, { header: 'Data Status', width: 22 },
      ],
      rows: budget.lines.map((l) => [
        l.department, l.room, l.equipment, l.refCode || 'Manual', l.manual ? null : l.standardizedQty, l.requiredQty,
        money(l.unitCost), money(l.requiredTotal), money(l.costVariance), l.priceSource, l.status,
      ]),
      footer: [['Total (priced lines)', null, null, null, null, null, null, budget.requiredTotal, budget.costVariance,
        budget.priceLockDate ? `Prices frozen on ${budget.priceLockDate.slice(0, 16).replace('T', ' ')} UTC` : null, `${budget.exceptions} exception(s) excluded`]],
    }])
    downloadBlob(blob, `${project.name}_Budget_Estimate.xlsx`) // AC-04
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Budget</h1>
          <p className="page-sub">{project.name} · Required Qty × {lock ? 'approved Landed Unit Cost as frozen' : 'latest approved Landed Unit Cost'}{cur != null ? ` · ${Currency[cur]}` : ''}</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={exportBudget} disabled={!budget?.lines.length}><Download /> Export Budget</button>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      {lock && (
        <div className="field-hint" role="status" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lock size={14} />
          <span>
            Prices frozen on <b>{new Date(lock).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</b>, when the project was marked Done.
            Prices approved in Price Master after that do not change this budget. Set the project back to Pending to use the latest prices.
          </span>
        </div>
      )}

      <div className="kpis">
        <Kpi icon={<Wallet />} tone="accent" label="Required Total" value={fmt(budget?.requiredTotal, cur)} sub={`${budget?.priced ?? 0} priced lines`} />
        <Kpi icon={<Calculator />} tone="info" label="Standardized Total" value={fmt(budget?.standardTotal, cur)} sub="At governed standard quantities" />
        <Kpi icon={<TrendingUp />} tone={budget && budget.costVariance > 0 ? 'warn' : 'ok'} label="Cost Variance" value={signed(budget?.costVariance, cur)} sub="Required vs standardized" />
        <Kpi icon={<CircleAlert />} tone={budget?.exceptions ? 'bad' : 'ok'} label="Exceptions" value={String(budget?.exceptions ?? 0)} sub="Excluded from the total" />
      </div>

      {budget && !treeLoading && budget.lines.length > 0 && <BudgetCharts lines={budget.lines} cur={cur} priced={budget.priced} exceptions={budget.exceptions} />}

      <section className="table-card">
        <div className="card-head">
          <div className="segmented" role="tablist">
            {(['all', 'priced', 'exceptions'] as const).map((f) => (
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {f === 'all' ? `All (${budget?.lines.length ?? 0})` : f === 'priced' ? `Priced (${budget?.priced ?? 0})` : `Exceptions (${budget?.exceptions ?? 0})`}
              </button>
            ))}
          </div>
          <label className="table-search">
            <Search />
            <input className="input" placeholder="Search department, room, equipment…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {(!budget || treeLoading) && !loadErr && <div className="dropdown-empty">Loading…</div>}
        {budget && !treeLoading && budget.lines.length === 0 && (
          <EmptyState icon={<Wallet />} title="No equipment planned" action={<button className="btn" onClick={() => onNavigate('workspace')}>Open Project Workspace</button>}>
            Plan rooms and equipment in Project Workspace; the budget is calculated from them.
          </EmptyState>
        )}
        {budget && rows.length > 0 && (
          <div className="table-scroll">
            <table className="data static">
              <thead>
                <tr>
                  <th>Department / Room</th><th>Equipment</th><th className="r">Std Qty</th><th className="r">Req Qty</th>
                  <th className="r">Landed Unit Cost</th><th className="r">Required Total</th><th className="r">Cost Variance</th><th>Price Source</th><th>Data Status</th>
                </tr>
              </thead>
              <tbody>{rows.map((l) => <Row key={l.id} l={l} cur={cur} />)}</tbody>
              {filter !== 'exceptions' && (
                <tfoot>
                  <tr className="total-row">
                    <td colSpan={5}>Total (priced lines)</td>
                    <td className="r nowrap">{fmt(budget.requiredTotal, cur)}</td>
                    <td className="r nowrap">{signed(budget.costVariance, cur)}</td>
                    <td colSpan={2} className="cell-sub">{budget.exceptions ? `${budget.exceptions} exception${budget.exceptions === 1 ? '' : 's'} excluded` : 'All lines priced'}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function Row({ l, cur }: { l: BudgetLine; cur?: number }) {
  const priced = l.status === 'Priced'
  return (
    <tr className={priced ? '' : 'row-exception'}>
      <td><div>{l.department}</div><div className="cell-sub">{l.room}</div></td>
      <td>
        <div className="cell-name">{l.equipment}</div>
        <div className="cell-sub">{l.manual ? 'Manual line' : <span className="mono">{l.refCode}</span>}</div>
      </td>
      <td className="r">{l.manual ? '—' : l.standardizedQty}</td>
      <td className="r">{l.requiredQty}</td>
      <td className="r nowrap">{fmt(l.unitCost, cur)}</td>
      <td className="r nowrap"><b>{fmt(l.requiredTotal, cur)}</b></td>
      <td className={`r nowrap variance${l.costVariance ? (l.costVariance > 0 ? ' up' : ' down') : ''}`}>{signed(l.costVariance, cur)}</td>
      <td className="cell-sub price-src">{l.priceSource || '—'}</td>
      <td><StatusPill tone={priced ? 'ok' : 'bad'}>{l.status}</StatusPill></td>
    </tr>
  )
}

/**
 * Two read-outs above the table (which stays the full data view):
 * required total by department (one series, single hue, sorted bars) and price coverage (part-to-whole, status colors + labels).
 */
function BudgetCharts({ lines, cur, priced, exceptions }: { lines: BudgetLine[]; cur?: number; priced: number; exceptions: number }) {
  const depts = useMemo(() => {
    const m = new Map<string, { total: number; lines: number }>()
    for (const l of lines) {
      if (l.status !== 'Priced') continue
      const name = l.department.split(' · ')[0]
      const d = m.get(name) ?? { total: 0, lines: 0 }
      d.total += l.requiredTotal ?? 0
      d.lines += 1
      m.set(name, d)
    }
    return [...m.entries()].map(([name, d]) => ({ name, ...d })).sort((a, b) => b.total - a.total)
  }, [lines])
  const max = Math.max(1, ...depts.map((d) => d.total))
  const sum = depts.reduce((s, d) => s + d.total, 0)
  const all = priced + exceptions
  const pct = all ? Math.round((priced / all) * 100) : 0

  return (
    <div className="viz-grid">
      <section className="table-card viz-card" aria-labelledby="viz-dept">
        <div className="viz-head">
          <h2 id="viz-dept" className="section-title">Required total by department</h2>
          <span className="cell-sub">Priced lines only · {depts.length} department{depts.length === 1 ? '' : 's'}</span>
        </div>
        {depts.length === 0 ? <div className="dropdown-empty">No priced lines yet.</div> : (
          <div className="viz-bars" role="list">
            {depts.map((d) => {
              const share = sum ? Math.round((d.total / sum) * 100) : 0
              return (
                <div key={d.name} className="viz-row" role="listitem" tabIndex={0} aria-label={`${d.name}: ${fmt(d.total, cur)}, ${share}% of the total, ${d.lines} priced lines`}>
                  <span className="viz-label" title={d.name}>{d.name}</span>
                  <span className="viz-track"><span className="viz-bar" style={{ width: `${Math.max(1.5, (d.total / max) * 100)}%` }} /></span>
                  <span className="viz-value">{fmt(d.total, cur)}</span>
                  <span className="viz-tip" role="tooltip">
                    <b>{d.name}</b>
                    <span>{fmt(d.total, cur)}</span>
                    <span>{share}% of total · {d.lines} priced line{d.lines === 1 ? '' : 's'}</span>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="table-card viz-card" aria-labelledby="viz-cov">
        <div className="viz-head">
          <h2 id="viz-cov" className="section-title">Price coverage</h2>
          <span className="cell-sub">{all} equipment line{all === 1 ? '' : 's'}</span>
        </div>
        <div className="viz-cover">
          <div className="viz-big"><span className="count-up">{pct}</span><small>%</small><span className="cell-sub">of lines have an approved price</span></div>
          <div className="viz-split" role="img" aria-label={`${priced} priced, ${exceptions} missing an approved price`}>
            {priced > 0 && <span className="seg ok" style={{ flex: priced }} />}
            {exceptions > 0 && <span className="seg bad" style={{ flex: exceptions }} />}
          </div>
          <ul className="viz-legend">
            <li><CircleCheck className="ok-ic" /> <b>{priced}</b> Priced <span className="cell-sub">in the total</span></li>
            <li><CircleAlert className="bad-ic" /> <b>{exceptions}</b> Missing price <span className="cell-sub">excluded</span></li>
          </ul>
        </div>
      </section>
    </div>
  )
}

function Kpi({ icon, tone, label, value, sub }: { icon: ReactNode; tone: 'accent' | 'info' | 'ok' | 'warn' | 'bad'; label: string; value: string; sub: string }) {
  return (
    <div className={`kpi${tone === 'accent' ? '' : ` ${tone}`}`}>
      <div className="kpi-top"><span className={`kpi-icon tint-${tone}`}>{icon}</span><span className="kpi-label">{label}</span></div>
      <div className="kpi-value nowrap">{value}</div>
      <div className="kpi-ctx">{sub}</div>
    </div>
  )
}
