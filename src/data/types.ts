// App-side shapes of the Tender BOQ tables (SRS §6). Mapped from the generated
// Dataverse models in repo.ts so screens never touch raw column names.

export interface Project {
  id: string
  name: string
  code: string
  /** Name of the project's Business Unit; the typed name on projects set up before it was picked from the list. */
  hospital: string
  businessUnitId?: string
  /** Region of the Business Unit; the stored Country on projects without one. */
  country: string
  projectType?: number
  budgetCurrency?: number
  creationDate?: string // YYYY-MM-DD
  designIntakeMode?: number
  designRevision: string
  approvalStatus?: number
  sourceBaselineId?: string
  /** Set when the project is marked Done: Budget only uses prices approved up to this moment (ISO date-time). */
  priceLockDate?: string
}

/** A Business Unit and the region it belongs to (EGY, KSA…). */
export interface BusinessUnitRef { id: string; name: string; region: string }

export interface DepartmentMaster { id: string; name: string }

export interface ProjectDepartment {
  id: string
  projectId: string
  departmentId: string
  departmentName: string
  floor: string
  /** Free-text tag that tells two copies of the same department apart, e.g. "East Wing". */
  label: string
}

/** How a project department is shown everywhere: governed name, plus its label when it has one. */
export const deptTitle = (d: Pick<ProjectDepartment, 'departmentName' | 'label'>) => (d.label ? `${d.departmentName} – ${d.label}` : d.departmentName)

export interface Room {
  id: string
  projectDepartmentId: string
  roomMark: string
  remarkableSpot: string
  beds: number
}

export interface EquipmentLine {
  id: string
  roomId: string
  name: string
  refId?: string // DepartmentEquipmentReference; empty for a manual line
  equipmentId?: string // Asset master, on earlier lines
  specId?: string // Equipment Specs; set on a manual line picked from that list
  equipmentType?: number
  quantityBasis?: number
  factor: number
  essentiality?: number
  brand: string
  model: string
  standardizedQty: number
  requiredQty: number
  isRemoved: boolean
}

export interface SourceFile {
  id: string
  projectId: string
  name: string
  designRevision: string
  uploadDate?: string
}

/** Everything under one project, loaded together so every screen reads the same live state. */
export interface ProjectTree {
  departments: ProjectDepartment[]
  rooms: Room[]
  lines: EquipmentLine[]
  sourceFiles: SourceFile[]
}

export const EMPTY_TREE: ProjectTree = { departments: [], rooms: [], lines: [], sourceFiles: [] }
