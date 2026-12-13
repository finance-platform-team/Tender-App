import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Bell, ChevronRight, ChevronUp, CornerDownLeft, FileText, LayoutDashboard, LogOut, Menu, Moon, Plus,
  Search, Sun, ArrowUpDown,
} from 'lucide-react'
import type { Theme } from '../theme'
import { daysUntil, formatDate, type Tender } from '../tenders'
import { initials, useEscape, usePopover } from './hooks'

export type PageId = 'overview' | 'tenders'
export type RegionFilter = 'All' | 'Egypt' | 'KSA'

export interface NavItem { id: PageId; label: string; icon: ReactNode; count?: number }
export interface UserInfo { name: string; email: string }

const PAGE_META: Record<PageId, { section: string; title: string }> = {
  overview: { section: 'Workspace', title: 'Overview' },
  tenders: { section: 'Workspace', title: 'Tenders' },
}

interface SidebarProps {
  items: NavItem[]
  page: PageId
  onNavigate: (p: PageId) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  mobileOpen: boolean
  theme: Theme
  onTheme: (t: Theme) => void
  user: UserInfo
}

export function Sidebar({ items, page, onNavigate, collapsed, onToggleCollapsed, mobileOpen, theme, onTheme, user }: SidebarProps) {
  const { open: acctOpen, setOpen: setAcctOpen, ref: acctRef } = usePopover()
  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`} aria-label="Main navigation">
      <div className="brand">
        <button className="brand-logo" onClick={onToggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>T</button>
        <div className="brand-text">
          <div className="brand-name">Tender App</div>
          <div className="brand-sub">Andalusia Group</div>
        </div>
      </div>

      <nav className="nav">
        <div className="nav-group">
          <div className="nav-label">Workspace</div>
          {items.map((it) => (
            <button
              key={it.id}
              className={`nav-item${page === it.id ? ' active' : ''}`}
              onClick={() => onNavigate(it.id)}
              title={collapsed ? it.label : undefined}
              aria-current={page === it.id ? 'page' : undefined}
            >
              {it.icon}
              <span className="nav-text">{it.label}</span>
              {!!it.count && <span className="nav-count">{it.count}</span>}
              {!!it.count && <span className="nav-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </nav>

      <div className="sidebar-foot">
        <div className="theme-toggle" role="group" aria-label="Theme">
          <button className={theme === 'light' ? 'on' : ''} onClick={() => onTheme('light')} aria-pressed={theme === 'light'} title="Light"><Sun /><span>Light</span></button>
          <button className={theme === 'dark' ? 'on' : ''} onClick={() => onTheme('dark')} aria-pressed={theme === 'dark'} title="Dark"><Moon /><span>Dark</span></button>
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
              <button className="dropdown-item" role="menuitem" onClick={() => { onTheme(theme === 'dark' ? 'light' : 'dark'); setAcctOpen(false) }}>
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

interface TopbarProps {
  page: PageId
  onMenu: () => void
  onSearch: () => void
  region: RegionFilter
  onRegion: (r: RegionFilter) => void
  dueSoon: Tender[]
  onOpenTender: (t: Tender) => void
  user: UserInfo
}

export function Topbar({ page, onMenu, onSearch, region, onRegion, dueSoon, onOpenTender, user }: TopbarProps) {
  const { open: notifOpen, setOpen: setNotifOpen, ref: notifRef } = usePopover()
  const meta = PAGE_META[page]
  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label="Open menu"><Menu /></button>
      <div className="crumbs">
        <span className="crumb-section">{meta.section}</span>
        <ChevronRight />
        <span className="crumb-page">{meta.title}</span>
      </div>
      <div className="topbar-right">
        <button className="search-btn" onClick={onSearch} aria-label="Search">
          <Search /><span className="search-text">Search…</span><kbd>Ctrl K</kbd>
        </button>
        <div className="segmented" role="group" aria-label="Region">
          {(['All', 'Egypt', 'KSA'] as RegionFilter[]).map((r) => (
            <button key={r} className={region === r ? 'on' : ''} onClick={() => onRegion(r)} aria-pressed={region === r}>{r}</button>
          ))}
        </div>
        <div className="popover-wrap" ref={notifRef}>
          <button className="icon-btn" onClick={() => setNotifOpen(!notifOpen)} aria-label={`Notifications (${dueSoon.length})`} aria-expanded={notifOpen}>
            <Bell />{dueSoon.length > 0 && <span className="dot" />}
          </button>
          {notifOpen && (
            <div className="dropdown" role="menu">
              <div className="dropdown-title">Deadlines in the next 7 days</div>
              {dueSoon.length === 0 && <div className="dropdown-empty">Nothing due this week.</div>}
              {dueSoon.map((t) => (
                <button key={t.id} className="dropdown-item" role="menuitem" onClick={() => { onOpenTender(t); setNotifOpen(false) }}>
                  <FileText />
                  <span style={{ minWidth: 0 }}>
                    {t.title}
                    <span className="sub">{formatDate(t.deadline)} · {daysUntil(t.deadline) === 0 ? 'today' : `in ${daysUntil(t.deadline)} days`}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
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
  tenders: Tender[]
  onNavigate: (p: PageId) => void
  onNew: () => void
  onOpenTender: (t: Tender) => void
  onToggleTheme: () => void
  theme: Theme
}

export function CommandPalette({ onClose, tenders, onNavigate, onNew, onOpenTender, onToggleTheme, theme }: PaletteProps) {
  const [q, setQ] = useState('')
  const [hl, setHl] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  useEscape(true, onClose)

  const commands = useMemo<Command[]>(() => {
    const base: Command[] = [
      { id: 'new', group: 'Actions', label: 'New tender', icon: <Plus />, run: onNew },
      { id: 'theme', group: 'Actions', label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`, icon: theme === 'dark' ? <Sun /> : <Moon />, run: onToggleTheme },
      { id: 'go-overview', group: 'Go to', label: 'Overview', icon: <LayoutDashboard />, run: () => onNavigate('overview') },
      { id: 'go-tenders', group: 'Go to', label: 'Tenders', icon: <FileText />, run: () => onNavigate('tenders') },
    ]
    const items = tenders.map<Command>((t) => ({
      id: t.id, group: 'Tenders', label: t.title, sub: `${t.reference} · ${t.client}`, icon: <FileText />, run: () => onOpenTender(t),
    }))
    const needle = q.trim().toLowerCase()
    const all = [...base, ...items]
    if (!needle) return [...base, ...items.slice(0, 5)]
    return all.filter((c) => (c.label + ' ' + (c.sub ?? '')).toLowerCase().includes(needle)).slice(0, 30)
  }, [q, tenders, theme, onNew, onToggleTheme, onNavigate, onOpenTender])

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
          <input autoFocus className="cmd-input" placeholder="Search tenders or type a command…" value={q} onChange={(e) => { setQ(e.target.value); setHl(0) }} onKeyDown={onKey} aria-label="Search" />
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
