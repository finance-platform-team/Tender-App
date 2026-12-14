// Single in-memory source of project state shared by every screen, so a change
// made on one screen shows on the others without a reload (FR-02 AC-02, FR-13 AC-01).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { listProjects, loadProjectTree } from './repo'
import { ProjectCtx, type ProjectState } from './projectStore'
import { EMPTY_TREE, type Project, type ProjectTree } from './types'

const SELECTED_KEY = 'tender-boq.project'

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | undefined>(() => localStorage.getItem(SELECTED_KEY) ?? undefined)
  const [loaded, setLoaded] = useState<{ key: string; tree: ProjectTree }>()
  const [treeVersion, setTreeVersion] = useState(0)
  const [error, setError] = useState<string>()

  // Initial project list.
  useEffect(() => {
    let alive = true
    listProjects()
      .then((list) => { if (alive) { setProjects(list); setError(undefined) } })
      .catch((e: Error) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setProjectsLoading(false) })
    return () => { alive = false }
  }, [])

  const reloadProjects = useCallback(async () => {
    setProjectsLoading(true)
    try {
      const list = await listProjects()
      setProjects(list)
      setError(undefined)
      return list
    } catch (e) {
      setError((e as Error).message)
      return []
    } finally {
      setProjectsLoading(false)
    }
  }, [])

  // Fall back to the first project when nothing (or a deleted project) is selected.
  const project = projects.find((p) => p.id === selectedId) ?? projects[0]
  const projectId = project?.id
  const treeKey = `${projectId}:${treeVersion}`

  // Load the selected project's tree; reloads when the project changes or reloadTree() is called.
  useEffect(() => {
    if (!projectId) return
    let alive = true
    loadProjectTree(projectId)
      .then((tree) => { if (alive) { setLoaded({ key: treeKey, tree }); setError(undefined) } })
      .catch((e: Error) => { if (alive) { setLoaded({ key: treeKey, tree: EMPTY_TREE }); setError(e.message) } })
    return () => { alive = false }
  }, [projectId, treeKey])

  const treeLoading = !!projectId && loaded?.key !== treeKey
  // Keep showing the previous tree for the same project while it reloads.
  const sameProject = loaded?.key.split(':')[0] === projectId
  const tree = projectId && sameProject && loaded ? loaded.tree : EMPTY_TREE

  const reloadTree = useCallback(() => setTreeVersion((v) => v + 1), [])
  const setTree = useCallback((update: (t: ProjectTree) => ProjectTree) => {
    setLoaded((l) => (l ? { ...l, tree: update(l.tree) } : l))
  }, [])

  const selectProject = useCallback((id: string) => {
    setSelectedId(id)
    localStorage.setItem(SELECTED_KEY, id)
  }, [])

  const value = useMemo<ProjectState>(() => ({
    projects, projectsLoading, project, selectProject, tree, treeLoading, error,
    reloadProjects, reloadTree, setTree, setProjects,
  }), [projects, projectsLoading, project, selectProject, tree, treeLoading, error, reloadProjects, reloadTree, setTree])

  return <ProjectCtx.Provider value={value}>{children}</ProjectCtx.Provider>
}
