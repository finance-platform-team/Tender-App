import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileText, LayoutDashboard } from 'lucide-react'
import { getContext } from '@microsoft/power-apps/app'
import { CommandPalette, Sidebar, Topbar, type NavItem, type PageId, type RegionFilter, type UserInfo } from './components/shell'
import { TenderDrawer, type DrawerState } from './components/TenderDrawer'
import { useConfirm, useToast } from './components/hooks'
import { OverviewPage, TendersPage, type Preset } from './pages'
import { isDueSoon, isOpen, nextReference, type Tender } from './tenders'
import { readTheme, saveTheme, type Theme } from './theme'

const STORE_KEY = 'tender-app.tenders'
const COLLAPSE_KEY = 'tender-app.sidebar-collapsed'

function loadTenders(): Tender[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [page, setPage] = useState<PageId>('overview')
  const [preset, setPreset] = useState<Preset>('all')
  const [region, setRegion] = useState<RegionFilter>('All')
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const [mobileNav, setMobileNav] = useState(false)
  const [palette, setPalette] = useState(false)
  const [drawer, setDrawer] = useState<DrawerState>({ mode: 'closed' })
  const [all, setAll] = useState<Tender[]>(loadTenders)
  const [user, setUser] = useState<UserInfo>({ name: 'Signed-in user', email: '' })
  const { confirm, modal } = useConfirm()
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    getContext()
      .then((ctx) => setUser({ name: ctx.user.fullName || 'Signed-in user', email: ctx.user.userPrincipalName || '' }))
      .catch(() => { /* not running inside Power Apps (local dev) */ })
  }, [])

  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(all)) } catch { /* ignore */ } }, [all])
  useEffect(() => { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0') }, [collapsed])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
      else if (e.key === 'Escape') setMobileNav(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const tenders = useMemo(() => (region === 'All' ? all : all.filter((t) => t.region === region)), [all, region])
  const dueSoon = useMemo(() => tenders.filter(isDueSoon).sort((a, b) => a.deadline.localeCompare(b.deadline)), [tenders])

  const changeTheme = useCallback((t: Theme) => { setTheme(t); saveTheme(t) }, [])
  const toggleTheme = useCallback(() => changeTheme(theme === 'dark' ? 'light' : 'dark'), [theme, changeTheme])
  const navigate = useCallback((p: PageId) => { setPage(p); setMobileNav(false); if (p === 'tenders') setPreset('all') }, [])
  const openNew = useCallback(() => setDrawer({ mode: 'new' }), [])
  const openTender = useCallback((t: Tender) => setDrawer({ mode: 'view', tender: t }), [])
  const pick = (p: Preset) => { setPreset(p); setPage('tenders') }

  const save = async (data: Omit<Tender, 'id' | 'reference'>, existing?: Tender) => {
    if (existing) {
      const updated = { ...existing, ...data }
      setAll((list) => list.map((t) => (t.id === existing.id ? updated : t)))
      setDrawer({ mode: 'view', tender: updated })
      toast('Tender updated')
    } else {
      const created: Tender = { ...data, id: crypto.randomUUID(), reference: nextReference(all) }
      setAll((list) => [created, ...list])
      setDrawer({ mode: 'view', tender: created })
      toast(`Tender ${created.reference} created`)
    }
  }

  const remove = async (t: Tender) => {
    const ok = await confirm({ title: 'Delete tender?', message: `“${t.title}” (${t.reference}) will be deleted. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
    if (!ok) return
    setAll((list) => list.filter((x) => x.id !== t.id))
    setDrawer({ mode: 'closed' })
    toast('Tender deleted')
  }

  const nav: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard /> },
    { id: 'tenders', label: 'Tenders', icon: <FileText />, count: tenders.filter(isOpen).length },
  ]

  return (
    <div className="shell">
      <Sidebar
        items={nav} page={page} onNavigate={navigate}
        collapsed={collapsed} onToggleCollapsed={() => setCollapsed((c) => !c)} mobileOpen={mobileNav}
        theme={theme} onTheme={changeTheme} user={user}
      />
      <div className={`mobile-scrim${mobileNav ? ' open' : ''}`} onClick={() => setMobileNav(false)} aria-hidden="true" />
      <div className="shell-main">
        <Topbar
          page={page} onMenu={() => setMobileNav(true)} onSearch={() => setPalette(true)}
          region={region} onRegion={setRegion} dueSoon={dueSoon} onOpenTender={openTender} user={user}
        />
        <main>
          {page === 'overview'
            ? <OverviewPage tenders={tenders} onOpen={openTender} onNew={openNew} onPick={pick} />
            : <TendersPage tenders={tenders} onOpen={openTender} onNew={openNew} preset={preset} onPreset={setPreset} />}
        </main>
      </div>

      <TenderDrawer
        state={drawer}
        onClose={() => setDrawer({ mode: 'closed' })}
        onEdit={(t) => setDrawer({ mode: 'edit', tender: t })}
        onSave={save}
        onDelete={remove}
      />
      {palette && <CommandPalette
        onClose={() => setPalette(false)} tenders={tenders}
        onNavigate={navigate} onNew={openNew} onOpenTender={openTender} onToggleTheme={toggleTheme} theme={theme}
      />}
      {modal}
      {toastNode}
    </div>
  )
}
