import { useMemo, useState } from 'react'
import {
  AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, FileSearch, FileText, Plus, Trophy, Wallet, Hourglass,
} from 'lucide-react'
import {
  CATEGORIES, STATUSES, daysUntil, formatCompact, formatDate, formatMoney, isDueSoon, isOpen, isOverdue,
  statusLabel, statusTone, type Tender,
} from './tenders'
import { EmptyState, StatusPill } from './components/ui'

export type Preset = 'all' | 'open' | 'dueSoon' | 'awarded' | 'overdue'

function DataBanner() {
  return (
    <div className="alert" role="note">
      <span className="alert-icon"><AlertTriangle /></span>
      <div>
        <div className="alert-title">No data source connected yet</div>
        <div className="alert-detail">Tenders you add are saved in this browser only. Connect a Dataverse table or SharePoint list to share them with your team.</div>
      </div>
    </div>
  )
}

function Kpis({ tenders, onPick }: { tenders: Tender[]; onPick: (p: Preset) => void }) {
  const open = tenders.filter(isOpen)
  const due = tenders.filter(isDueSoon)
  const overdue = tenders.filter(isOverdue)
  const awarded = tenders.filter((t) => t.status === 'Awarded')
  const decided = tenders.filter((t) => t.status === 'Awarded' || t.status === 'Lost').length
  const pipeline = open.reduce((s, t) => s + (t.value ?? 0), 0)
  return (
    <div className="kpis">
      <button className="kpi info" onClick={() => onPick('open')}>
        <div className="kpi-top"><span className="kpi-icon tint-info"><FileText /></span><span className="kpi-label">Open tenders</span></div>
        <div className="kpi-value">{open.length}</div>
        <div className="kpi-ctx">of {tenders.length} in total</div>
      </button>
      <button className="kpi warn" onClick={() => onPick('dueSoon')}>
        <div className="kpi-top"><span className="kpi-icon tint-warn"><CalendarClock /></span><span className="kpi-label">Due in 7 days</span></div>
        <div className="kpi-value">{due.length}</div>
        <div className="kpi-ctx">submission deadlines</div>
      </button>
      <button className="kpi bad" onClick={() => onPick('overdue')}>
        <div className="kpi-top"><span className="kpi-icon tint-bad"><Hourglass /></span><span className="kpi-label">Overdue drafts</span></div>
        <div className="kpi-value">{overdue.length}</div>
        <div className="kpi-ctx">deadline passed, not submitted</div>
      </button>
      <button className="kpi ok" onClick={() => onPick('awarded')}>
        <div className="kpi-top"><span className="kpi-icon tint-ok"><Trophy /></span><span className="kpi-label">Awarded</span></div>
        <div className="kpi-value">{awarded.length}</div>
        <div className="kpi-ctx">{decided ? `${Math.round((awarded.length / decided) * 100)}% win rate` : 'no decisions yet'}</div>
      </button>
      <div className="kpi">
        <div className="kpi-top"><span className="kpi-icon tint-accent"><Wallet /></span><span className="kpi-label">Open pipeline</span></div>
        <div className="kpi-value">{formatCompact(pipeline)}</div>
        <div className="kpi-ctx">estimated value of open tenders</div>
      </div>
    </div>
  )
}

function TenderRows({ rows, onOpen, compact = false }: { rows: Tender[]; onOpen: (t: Tender) => void; compact?: boolean }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Reference</th>
          <th>Tender</th>
          {!compact && <th>Category</th>}
          {!compact && <th>Region</th>}
          <th>Status</th>
          <th>Deadline</th>
          <th className="r">Value</th>
          {!compact && <th>Owner</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const d = daysUntil(t.deadline)
          return (
            <tr key={t.id} onClick={() => onOpen(t)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(t) }}>
              <td data-label="Reference"><span className="mono">{t.reference}</span></td>
              <td data-label="Tender" className="card-title">
                <div className="cell-name">{t.title}</div>
                <div className="cell-sub">{t.client}</div>
              </td>
              {!compact && <td data-label="Category" className="secondary">{t.category}</td>}
              {!compact && <td data-label="Region" className="secondary">{t.region}</td>}
              <td data-label="Status"><StatusPill tone={statusTone(t)}>{statusLabel(t)}</StatusPill></td>
              <td data-label="Deadline" className="num">
                <span className={isOverdue(t) ? 'overdue' : undefined}>{formatDate(t.deadline)}</span>
                {isOpen(t) && d >= 0 && d <= 7 && <div className="cell-sub">{d === 0 ? 'today' : `in ${d} days`}</div>}
              </td>
              <td data-label="Value" className="r">{formatMoney(t.value)}</td>
              {!compact && <td data-label="Owner" className="secondary">{t.owner || '—'}</td>}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

interface PageProps {
  tenders: Tender[]
  onOpen: (t: Tender) => void
  onNew: () => void
}

export function OverviewPage({ tenders, onOpen, onNew, onPick }: PageProps & { onPick: (p: Preset) => void }) {
  const upcoming = useMemo(
    () => tenders.filter(isOpen).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 8),
    [tenders],
  )
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-sub">Where every tender stands, and which submission deadlines are coming up.</p>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={onNew}><Plus />New tender</button></div>
      </div>
      <DataBanner />
      <Kpis tenders={tenders} onPick={onPick} />
      <div className="table-card">
        <div className="filter-bar">
          <h2 style={{ fontSize: 15, fontWeight: 600 }}>Upcoming deadlines</h2>
          <span className="filter-count">Next {upcoming.length} open tenders</span>
        </div>
        {upcoming.length === 0 ? (
          <EmptyState icon={<CalendarClock />} title="No open tenders" action={<button className="btn btn-primary" onClick={onNew}><Plus />New tender</button>}>
            Open tenders will appear here, sorted by submission deadline.
          </EmptyState>
        ) : (
          <div className="table-scroll"><TenderRows rows={upcoming} onOpen={onOpen} compact /></div>
        )}
      </div>
    </div>
  )
}

const PAGE_SIZE = 10
const PRESET_LABEL: Record<Preset, string> = { all: 'All', open: 'Open', dueSoon: 'Due in 7 days', overdue: 'Overdue', awarded: 'Awarded' }

export function TendersPage({ tenders, onOpen, onNew, preset, onPreset }: PageProps & { preset: Preset; onPreset: (p: Preset) => void }) {
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pageState, setPageState] = useState({ key: '', page: 1 })

  const byPreset = useMemo(() => tenders.filter((t) => {
    switch (preset) {
      case 'open': return isOpen(t)
      case 'dueSoon': return isDueSoon(t)
      case 'overdue': return isOverdue(t)
      case 'awarded': return t.status === 'Awarded'
      default: return true
    }
  }), [tenders, preset])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return byPreset
      .filter((t) => category === 'All' || t.category === category)
      .filter((t) => !status || t.status === status)
      .filter((t) => !from || t.deadline >= from)
      .filter((t) => !to || t.deadline <= to)
      .filter((t) => !q || [t.title, t.client, t.reference, t.owner].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
  }, [byPreset, category, status, from, to, search])

  // Any filter change sends the user back to page 1.
  const filterKey = JSON.stringify([category, status, from, to, search, preset])
  const page = pageState.key === filterKey ? pageState.page : 1
  const setPage = (n: number) => setPageState({ key: filterKey, page: n })
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visible = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const catCount = (c: string) => byPreset.filter((t) => c === 'All' || t.category === c).length
  const filtered = !!(search || status || from || to || category !== 'All')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Tenders</h1>
          <p className="page-sub">Every tender with its client, status, submission deadline and estimated value. Click a row to see details or edit it.</p>
        </div>
        <div className="page-actions"><button className="btn btn-primary" onClick={onNew}><Plus />New tender</button></div>
      </div>

      <div className="cat-pills" role="group" aria-label="Category">
        {['All', ...CATEGORIES].map((c) => (
          <button key={c} className={`cat-pill${category === c ? ' on' : ''}`} onClick={() => setCategory(c)} aria-pressed={category === c}>
            {c}<span className="c">{catCount(c)}</span>
          </button>
        ))}
      </div>

      <div className="table-card">
        <div className="filter-bar">
          <div className="filter-search">
            <FileSearch />
            <input className="input" placeholder="Search title, client, reference…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search tenders" />
          </div>
          <select className="select" value={preset} onChange={(e) => onPreset(e.target.value as Preset)} aria-label="View">
            {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
          </select>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <div className="date-range">
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Deadline from" />
            <span className="muted">–</span>
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Deadline to" />
          </div>
          <span className="filter-count">Showing {rows.length} of {tenders.length}</span>
        </div>

        {rows.length === 0 ? (
          tenders.length === 0 ? (
            <EmptyState icon={<FileText />} title="No tenders yet" action={<button className="btn btn-primary" onClick={onNew}><Plus />New tender</button>}>
              Add your first tender to start tracking deadlines and outcomes.
            </EmptyState>
          ) : (
            <EmptyState icon={<FileSearch />} title="No matching tenders"
              action={filtered || preset !== 'all' ? <button className="btn" onClick={() => { setSearch(''); setStatus(''); setFrom(''); setTo(''); setCategory('All'); onPreset('all') }}>Clear filters</button> : undefined}>
              Try a different search or clear the filters.
            </EmptyState>
          )
        ) : (
          <>
            <div className="table-scroll"><TenderRows rows={visible} onOpen={onOpen} /></div>
            <div className="table-foot">
              <span>{(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, rows.length)} of {rows.length}</span>
              {pages > 1 && (
                <div className="pager">
                  <button onClick={() => setPage(current - 1)} disabled={current === 1} aria-label="Previous page"><ChevronLeft /></button>
                  {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
                    <button key={n} className={n === current ? 'on' : ''} onClick={() => setPage(n)} aria-current={n === current ? 'page' : undefined}>{n}</button>
                  ))}
                  <button onClick={() => setPage(current + 1)} disabled={current === pages} aria-label="Next page"><ChevronRight /></button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
