import { createContext, useContext } from 'react'
import type { Project, ProjectTree } from './types'

export interface ProjectState {
  projects: Project[]
  projectsLoading: boolean
  project?: Project
  selectProject: (id: string) => void
  tree: ProjectTree
  treeLoading: boolean
  error?: string
  reloadProjects: () => Promise<Project[]>
  reloadTree: () => void
  /** Apply a local change immediately, after a successful save. */
  setTree: (update: (t: ProjectTree) => ProjectTree) => void
  setProjects: (update: (p: Project[]) => Project[]) => void
}

export const ProjectCtx = createContext<ProjectState | null>(null)

export function useProjects(): ProjectState {
  const v = useContext(ProjectCtx)
  if (!v) throw new Error('useProjects must be used inside ProjectProvider')
  return v
}
