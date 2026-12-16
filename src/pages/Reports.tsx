// Reports: FR-13 (#84141). Preview and export always come from the live project tree (no reload needed).
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BarChart3, ClipboardList, Download, Eye, FileSpreadsheet, Hospital, ListChecks, Plug, Plus } from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { PRICE_STATUS } from '../data/choices'
import { listPrices, type PriceRecord } from '../data/prices'
import { listAllReferences } from '../data/reference'
import { listMeps, type Mep } from '../data/workspace'
import { buildBudget } from '../data/budget'
import { REPORT_TYPES, buildReport, reportFileName, reportSheet, type PricingView, type ReportType } from '../data/reports'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import type { PageId } from '../screens'
import { EmptyState } from '../components/ui'
import { Field } from '../components/form'

const REPORT_META: Record<ReportType, { icon: ReactNode; desc: string }> = {
  boq: { icon: <ListChecks />, desc: 'Equipment and quantities by department and room' },
  specs: { icon: <ClipboardList />, desc: 'BOQ plus brand, model and technical specs' },
  requirements: { icon: <Plug />, desc: 'BOQ, specs and MEP requirements per line' },
  summary: { icon: <BarChart3 />, desc: 'Priced totals per room or item for the tender' },
}

const fmtNum = (v: unknown, money?: boolean) =>
  typeof v === 'number' ? v.toLocaleString('en-US', money ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 }) : (v as string) ?? ''

export function Reports({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { project, tree, treeLoading } = useProjects()
  const [type, setType] = useState<ReportType>('boq')
  const [previewed, setPreviewed] = useState<ReportType>()
  const [view, setView] = useState<PricingView>('room')
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [refCodes, setRefCodes] = useState<Map<string, string>>(new Map())
  const [meps, setMeps] = useState<Map<string, Mep>>(new Map())
  const [loadErr, setLoadErr] = useState<string>()

  useEffect(() => {
    let alive = true
    Promise.all([listPrices(), listAllReferences(), listMeps()])
      .then(([p, r, m]) => { if (alive) { setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)); setRefCodes(new Map(r.map((x) => [x.id, x.refCode]))); setMeps(m) } })
      .catch((e) => { if (alive) setLoadErr((e as Error).message) })
    return () => { alive = false }
  }, [])

  const budget = useMemo(() => (project && prices ? buildBudget(project, tree, prices, refCodes) : undefined), [project, tree, prices, refCodes])
  // Recomputed from the live tree on every change, so a Workspace edit shows without reload (AC-01).
  const report = useMemo(
    () => (project && previewed ? buildReport(previewed, view, { project, tree, budget, meps, refCodes }) : undefined),
    [project, previewed, view, tree, budget, meps, refCodes],
  )

  if (!project) {
    return (
      <div className="page">
        <h1 className="page-title">Reports</h1>
        <section className="table-card">
          <EmptyState icon={<Hospital />} title="No project selected" action={<button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}>
            Select a project to preview and export its BOQ reports.
          </EmptyState>
        </section>
      </div>
    )
  }

  const ready = !!prices && !treeLoading
  const exportReport = () => {
    if (!report) return
    downloadBlob(buildXlsx([reportSheet(report)]), reportFileName(project, report.type)) // AC-04
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reports</h1>
          <p className="page-sub">{project.name} · always generated from the project's current live state</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={exportReport} disabled={!report || !report.rows.length}><Download /> Export to Excel</button>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <div className="report-cards" role="radiogroup" aria-label="Report type">
        {REPORT_TYPES.map((t) => {
          const meta = REPORT_META[t.id]
          const on = type === t.id
          return (
            <button key={t.id} type="button" role="radio" aria-checked={on} className={`report-card${on ? ' on' : ''}`} disabled={!ready}
              onClick={() => { setType(t.id); setPreviewed(t.id) }}>
              <span className="report-icon">{meta.icon}</span>
              <span className="report-title">{t.label}</span>
              <span className="cell-sub">{meta.desc}</span>
              {on && previewed === t.id && <span className="report-live"><Eye /> Previewing</span>}
            </button>
          )
        })}
      </div>

      <section className="table-card">
        <div className="card-body report-controls">
          {type === 'summary' && (
            <Field label="Pricing View">
              <div className="segmented">
                <button type="button" className={view === 'room' ? 'on' : ''} onClick={() => setView('room')}>Price-per-Room</button>
                <button type="button" className={view === 'item' ? 'on' : ''} onClick={() => setView('item')}>Price-per-Item</button>
              </div>
            </Field>
          )}
          <span className="cell-sub">{ready ? 'Pick a report above to preview it. The preview follows every Workspace change live.' : 'Loading project data…'}</span>
          <button className="btn" onClick={() => setPreviewed(type)} disabled={!ready} style={{ marginLeft: 'auto' }}><Eye /> {ready ? 'Refresh preview' : 'Loading…'}</button>
        </div>
      </section>

      <section className="table-card">
        {!report && (
          <EmptyState icon={<FileSpreadsheet />} title="No preview yet">Pick a report above to preview it here, then export it to Excel.</EmptyState>
        )}
        {report && (
          <>
            <div className="card-head">
              <span className="kpi-icon tint-accent"><FileSpreadsheet /></span>
              <div style={{ minWidth: 0 }}>
                <h2 className="section-title" style={{ margin: 0 }}>{report.title}</h2>
                <div className="page-sub">{report.rows.filter((r) => !r.kind).length} line(s) · {reportFileName(project, report.type)}{report.note ? ` · ${report.note}` : ''}</div>
              </div>
            </div>
            {report.rows.length === 0 ? (
              <EmptyState icon={<FileSpreadsheet />} title="No equipment planned" action={<button className="btn" onClick={() => onNavigate('workspace')}>Open Project Workspace</button>}>
                Plan rooms and equipment in Project Workspace; reports are built from them.
              </EmptyState>
            ) : (
              <div className="table-scroll">
                <table className="data static report-table">
                  <thead><tr>{report.columns.map((c) => <th key={c.header} className={c.money || c.num ? 'r' : ''}>{c.header}</th>)}</tr></thead>
                  <tbody>
                    {report.rows.map((r, i) => (
                      <tr key={i} className={r.kind ? `report-${r.kind}` : ''}>
                        {r.kind === 'group'
                          ? <td colSpan={report.columns.length}>{r.cells[0]}</td>
                          : r.kind === 'meta'
                          ? <><td className="cell-name">{r.cells[0]}</td><td colSpan={report.columns.length - 1}>{r.cells[1]}</td></>
                          : r.cells.map((v, j) => <td key={j} className={report.columns[j].money || report.columns[j].num ? 'r nowrap' : ''}>{fmtNum(v, report.columns[j].money)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {report.footer.map((f, i) => (
                      <tr key={i} className="total-row">{f.map((v, j) => <td key={j} className={report.columns[j]?.money || report.columns[j]?.num ? 'r nowrap' : ''}>{fmtNum(v, report.columns[j]?.money)}</td>)}</tr>
                    ))}
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
