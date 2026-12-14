import { Construction, RefreshCw } from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { label, ApprovalStatus } from '../data/choices'
import type { ScreenMeta } from '../screens'
import { PAGE_ICONS } from '../components/pageIcons'
import { StatusPill } from '../components/ui'

/** Stand-in for a screen that is built in a later step. Shows its stories and the live project data it will use. */
export function ScreenPlaceholder({ meta }: { meta: ScreenMeta }) {
  const { project, tree, treeLoading, projectsLoading, error, reloadTree, reloadProjects } = useProjects()
  const active = tree.lines.filter((l) => !l.isRemoved)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{meta.title}</h1>
          <p className="page-sub">{meta.purpose}</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => { void reloadProjects(); reloadTree() }} disabled={treeLoading || projectsLoading}>
            <RefreshCw className={treeLoading || projectsLoading ? 'spin' : undefined} /> Refresh data
          </button>
        </div>
      </div>

      {error && <div className="form-error" role="alert">Couldn't load data from Dataverse. {error}</div>}

      <div className="kpis">
        <Kpi label="Project" value={projectsLoading ? '…' : project?.name ?? '—'} ctx={project ? label(ApprovalStatus, project.approvalStatus) || 'No approval status' : 'No project selected'} />
        <Kpi label="Departments" value={treeLoading ? '…' : String(tree.departments.length)} />
        <Kpi label="Rooms" value={treeLoading ? '…' : String(tree.rooms.length)} />
        <Kpi label="Equipment lines" value={treeLoading ? '…' : String(active.length)} ctx={tree.lines.length > active.length ? `${tree.lines.length - active.length} removed` : undefined} />
        <Kpi label="Source files" value={treeLoading ? '…' : String(tree.sourceFiles.length)} />
      </div>

      <section className="table-card placeholder-card">
        <div className="placeholder-head">
          <span className="kpi-icon">{PAGE_ICONS[meta.id]}</span>
          <div>
            <div className="placeholder-title">Built in step {meta.step}</div>
            <div className="page-sub">This screen will deliver the user stories below.</div>
          </div>
          <StatusPill tone="warn"><Construction size={13} /> Not built yet</StatusPill>
        </div>
        <ul className="story-list">
          {meta.stories.map((s) => (
            <li key={s.id}><span className="story-id">{s.id}</span>{s.title}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function Kpi({ label, value, ctx }: { label: string; value: string; ctx?: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" title={value}>{value}</div>
      {ctx && <div className="kpi-ctx">{ctx}</div>}
    </div>
  )
}
