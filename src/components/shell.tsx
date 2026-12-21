import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpDown, Check, ChevronRight, ChevronUp, ChevronsUpDown, CornerDownLeft, Hospital, LogOut, Menu, Moon, Search, Sun,
} from 'lucide-react'
import type { Theme } from '../theme'
import { originOf, type Origin } from '../themeTransition'
import { SCREENS, screen, type PageId } from '../screens'
import { useProjects } from '../data/projectStore'
import { PAGE_ICONS } from './pageIcons'
import { initials, useEscape, usePopover } from './hooks'

export interface UserInfo { name: string; email: string }

const GROUPS = ['Planning', 'Governance', 'Commercial'] as const

interface SidebarProps {
  page: PageId
  onNavigate: (p: PageId) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  mobileOpen: boolean
  theme: Theme
  onTheme: (t: Theme, origin?: Origin) => void
  user: UserInfo
}

export function Sidebar({ page, onNavigate, collapsed, onToggleCollapsed, mobileOpen, theme, onTheme, user }: SidebarProps) {
  const { open: acctOpen, setOpen: setAcctOpen, ref: acctRef } = usePopover()
  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`} aria-label="Main navigation">
      <div className="brand">
        <button className="brand-logo" onClick={onToggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>T</button>
        <div className="brand-text">
          <div className="brand-name">Tender BOQ</div>
          <div className="brand-sub">Planning &amp; Evaluation</div>
        </div>
      </div>

      <nav className="nav">
        {GROUPS.map((g) => (
          <div className="nav-group" key={g}>
            <div className="nav-label">{g}</div>
            {SCREENS.filter((s) => s.group === g).map((s) => (
              <button
                key={s.id}
                className={`nav-item${page === s.id ? ' active' : ''}`}
                onClick={() => onNavigate(s.id)}
                title={collapsed ? s.title : undefined}
                aria-current={page === s.id ? 'page' : undefined}
              >
                {PAGE_ICONS[s.id]}
                <span className="nav-text">{s.title}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className={`theme-toggle ${theme}`} role="group" aria-label="Theme">
          <button className={theme === 'light' ? 'on' : ''} onClick={(e) => onTheme('light', originOf(e.currentTarget))} aria-pressed={theme === 'light'} title="Light"><Sun /><span>Light</span></button>
          <button className={theme === 'dark' ? 'on' : ''} onClick={(e) => onTheme('dark', originOf(e.currentTarget))} aria-pressed={theme === 'dark'} title="Dark"><Moon /><span>Dark</span></button>
        </div>
        <div className="account" ref={acctRef}>
          <button className="account-card" onClick={() => setAcctOpen(!acctOpen)} aria-expanded={acctOpen}>
            <span className="avatar">{initials(user.name)}</span>
            <span className="account-meta">
              <span className="account-name" style={{ display: 'block' }}>{user.name}</span>
              <span className="account-sub" style={{ display: 'block' }}>{user.email || 'Power Apps'}</span>
            </span>
            <ChevronUp size={16} className="muted" />
          </button>
          {acctOpen && (
            <div className="dropdown" role="menu">
              <div className="dropdown-title">Signed in</div>
              <div className="dropdown-item" style={{ cursor: 'default' }}>
                <span>{user.name}<span className="sub">{user.email || 'Signed in through Power Apps'}</span></span>
              </div>
              <button className="dropdown-item" role="menuitem" onClick={(e) => { onTheme(theme === 'dark' ? 'light' : 'dark', originOf(e.currentTarget)); setAcctOpen(false) }}>
                {theme === 'dark' ? <Sun /> : <Moon />} Switch to {theme === 'dark' ? 'light' : 'dark'} theme
              </button>
              <button className="dropdown-item" role="menuitem" onClick={() => { window.open('https://make.powerapps.com', '_blank'); setAcctOpen(false) }}>
                <LogOut /> Open Power Apps
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}

/** Picks the project every screen works on. */
export function ProjectPicker() {
  const { projects, projectsLoading, project, selectProject } = useProjects()
  const { open, setOpen, ref } = usePopover()
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const n = q.trim().toLowerCase()
    return n ? projects.filter((p) => `${p.name} ${p.code} ${p.hospital}`.toLowerCase().includes(n)) : projects
  }, [projects, q])

  return (
    <div className="popover-wrap project-picker" ref={ref}>
      <button className="picker-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox" disabled={projectsLoading && !projects.length}>
        <Hospital />
        <span className="picker-text">
          <span className="picker-label">Project</span>
          <span className="picker-value">{projectsLoading && !projects.length ? 'Loading…' : project?.name ?? 'No projects yet'}</span>
        </span>
        <ChevronsUpDown />
      </button>
      {open && (
        <div className="dropdown picker-menu" role="listbox">
          {projects.length > 6 && (
            <input autoFocus className="input picker-search" placeholder="Find a project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a project" />
          )}
          {list.length === 0 && <div className="dropdown-empty">{projects.length ? `No project matches “${q}”.` : 'No projects yet. Create one in Project Setup.'}</div>}
          {list.map((p) => (
            <button key={p.id} className="dropdown-item" role="option" aria-selected={p.id === project?.id} onClick={() => { selectProject(p.id); setOpen(false); setQ('') }}>
              <span style={{ minWidth: 0, flex: 1 }}>
                {p.name}
                <span className="sub">{[p.code, p.hospital].filter(Boolean).join(' · ') || 'No code yet'}</span>
              </span>
              {p.id === project?.id && <Check />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface TopbarProps {
  page: PageId
  onMenu: () => void
  onSearch: () => void
  user: UserInfo
}

export function Topbar({ page, onMenu, onSearch, user }: TopbarProps) {
  const meta = screen(page)
  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label="Open menu"><Menu /></button>
      <div className="crumbs">
        <span className="crumb-section">{meta.group}</span>
        <ChevronRight />
        <span className="crumb-page">{meta.title}</span>
      </div>
      <div className="topbar-right">
        <ProjectPicker />
        <button className="search-btn" onClick={onSearch} aria-label="Search">
          <Search /><span className="search-text">Search…</span><kbd>Ctrl K</kbd>
        </button>
        <div className="user-chip">
          <span className="avatar">{initials(user.name)}</span>
          <span className="who">
            <span className="who-name" style={{ display: 'block' }}>{user.name}</span>
            <span className="who-role" style={{ display: 'block' }}>{user.email || 'Member'}</span>
          </span>
        </div>
      </div>
    </header>
  )
}

interface Command { id: string; group: string; label: string; sub?: string; icon: ReactNode; run: () => void }

interface PaletteProps {
  onClose: () => void
  onNavigate: (p: PageId) => void
  onToggleTheme: () => void
  theme: Theme
}

export function CommandPalette({ onClose, onNavigate, onToggleTheme, theme }: PaletteProps) {
  const { projects, selectProject } = useProjects()
  const [q, setQ] = useState('')
  const [hl, setHl] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  useEscape(true, onClose)

  const commands = useMemo<Command[]>(() => {
    const pages: Command[] = SCREENS.map((s) => ({ id: `go-${s.id}`, group: 'Go to', label: s.title, sub: s.group, icon: PAGE_ICONS[s.id], run: () => onNavigate(s.id) }))
    const actions: Command[] = [
      { id: 'theme', group: 'Actions', label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`, icon: theme === 'dark' ? <Sun /> : <Moon />, run: onToggleTheme },
    ]
    const projs = projects.map<Command>((p) => ({
      id: p.id, group: 'Projects', label: p.name, sub: [p.code, p.hospital].filter(Boolean).join(' · '), icon: <Hospital />, run: () => selectProject(p.id),
    }))
    const needle = q.trim().toLowerCase()
    const all = [...pages, ...projs, ...actions]
    if (!needle) return [...pages, ...projs.slice(0, 5), ...actions]
    return all.filter((c) => (c.label + ' ' + (c.sub ?? '')).toLowerCase().includes(needle)).slice(0, 30)
  }, [q, projects, theme, onToggleTheme, onNavigate, selectProject])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${hl}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hl])

  const run = (c: Command) => { onClose(); c.run() }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, commands.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter' && commands[hl]) { e.preventDefault(); run(commands[hl]) }
  }

  let lastGroup = ''
  return (
    <div className="cmd-scrim" onClick={onClose}>
      <div className="cmd" role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-input-wrap">
          <Search />
          <input autoFocus className="cmd-input" placeholder="Go to a screen or switch project…" value={q} onChange={(e) => { setQ(e.target.value); setHl(0) }} onKeyDown={onKey} aria-label="Search" />
          <kbd>Esc</kbd>
        </div>
        <div className="cmd-list" ref={listRef} role="listbox">
          {commands.length === 0 && <div className="dropdown-empty">No results for “{q}”.</div>}
          {commands.map((c, i) => {
            const header = c.group !== lastGroup ? <div className="cmd-group">{c.group}</div> : null
            lastGroup = c.group
            return (
              <div key={c.id}>
                {header}
                <button data-idx={i} className={`cmd-item${i === hl ? ' hl' : ''}`} role="option" aria-selected={i === hl} onMouseMove={() => setHl(i)} onClick={() => run(c)}>
                  <span className="cmd-chip">{c.icon}</span>
                  <span style={{ minWidth: 0 }}>{c.label}{c.sub && <span className="sub">{c.sub}</span>}</span>
                </button>
              </div>
            )
          })}
        </div>
        <div className="cmd-foot">
          <span><ArrowUpDown size={13} /> Navigate</span>
          <span><CornerDownLeft size={13} /> Open</span>
          <span><kbd>Esc</kbd> Close</span>
        </div>
      </div>
    </div>
  )
}
