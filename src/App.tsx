import { useCallback, useEffect, useState } from 'react'
import { getContext } from '@microsoft/power-apps/app'
import { CommandPalette, Sidebar, Topbar, type UserInfo } from './components/shell'
import { ProjectProvider } from './data/ProjectContext'
import { useProjects } from './data/projectStore'
import { Dashboard } from './pages/Dashboard'
import { DesignIntake } from './pages/DesignIntake'
import { ProjectWorkspace } from './pages/workspace/ProjectWorkspace'
import { DepartmentReference } from './pages/DepartmentReference'
import { EquipmentSpecs } from './pages/EquipmentSpecs'
import { PriceMaster } from './pages/PriceMaster'
import { Budget } from './pages/Budget'
import { OffersEvaluation } from './pages/OffersEvaluation'
import { Reports } from './pages/Reports'
import { ScreenPlaceholder } from './pages/ScreenPlaceholder'
import { SCREENS, screen, type PageId } from './screens'
import { readTheme, saveTheme, type Theme } from './theme'
import { animateTheme, type Origin } from './themeTransition'

const COLLAPSE_KEY = 'tender-app.sidebar-collapsed'
const PAGE_KEY = 'tender-boq.page'

function readPage(): PageId {
  const saved = localStorage.getItem(PAGE_KEY)
  return SCREENS.some((s) => s.id === saved) ? (saved as PageId) : 'dashboard'
}

/** Projects or the project's plan failed to load: said on every screen, or it would look like there is no data. */
function LoadError() {
  const { error } = useProjects()
  return error ? <div className="form-error load-error" role="alert">Couldn't load data from Dataverse. {error}</div> : null
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [page, setPage] = useState<PageId>(readPage)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const [mobileNav, setMobileNav] = useState(false)
  const [palette, setPalette] = useState(false)
  const [user, setUser] = useState<UserInfo>({ name: 'Signed-in user', email: '' })

  useEffect(() => {
    getContext()
      .then((ctx) => setUser({ name: ctx.user.fullName || 'Signed-in user', email: ctx.user.userPrincipalName || '' }))
      .catch(() => { /* not running inside Power Apps (local dev) */ })
  }, [])

  useEffect(() => { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0') }, [collapsed])
  useEffect(() => { localStorage.setItem(PAGE_KEY, page) }, [page])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
      else if (e.key === 'Escape') setMobileNav(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const changeTheme = useCallback((t: Theme, origin?: Origin) => {
    if (t === theme) return
    animateTheme(t, () => { setTheme(t); saveTheme(t) }, origin)
  }, [theme])
  const toggleTheme = useCallback(() => changeTheme(theme === 'dark' ? 'light' : 'dark'), [theme, changeTheme])
  // The equipment name to start a new specification with, when Department Equipment Reference sends the user to add one.
  const [newSpec, setNewSpec] = useState<string>()
  const navigate = useCallback((p: PageId) => { setPage(p); setNewSpec(undefined); setMobileNav(false) }, [])

  return (
    <ProjectProvider>
      <div className="shell">
        <Sidebar
          page={page} onNavigate={navigate}
          collapsed={collapsed} onToggleCollapsed={() => setCollapsed((c) => !c)} mobileOpen={mobileNav}
          theme={theme} onTheme={changeTheme} user={user}
        />
        <div className={`mobile-scrim${mobileNav ? ' open' : ''}`} onClick={() => setMobileNav(false)} aria-hidden="true" />
        <div className="shell-main">
          <Topbar page={page} onMenu={() => setMobileNav(true)} onSearch={() => setPalette(true)} user={user} />
          <main>
            <LoadError />
            {page === 'dashboard' ? <Dashboard onNavigate={navigate} />
              : page === 'intake' ? <DesignIntake onNavigate={navigate} />
              : page === 'workspace' ? <ProjectWorkspace onNavigate={navigate} />
              : page === 'reference' ? <DepartmentReference onAddSpec={(name) => { navigate('specs'); setNewSpec(name) }} />
              : page === 'specs' ? <EquipmentSpecs addName={newSpec} />
              : page === 'prices' ? <PriceMaster />
              : page === 'budget' ? <Budget onNavigate={navigate} />
              : page === 'offers' ? <OffersEvaluation onNavigate={navigate} />
              : page === 'reports' ? <Reports onNavigate={navigate} />
              : <ScreenPlaceholder key={page} meta={screen(page)} />}
          </main>
        </div>
        {palette && <CommandPalette onClose={() => setPalette(false)} onNavigate={navigate} onToggleTheme={toggleTheme} theme={theme} />}
      </div>
    </ProjectProvider>
  )
}
