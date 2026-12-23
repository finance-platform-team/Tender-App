// The 8 screens of the SRS (§5.1), with the user stories each one delivers, plus Equipment Specs (requested outside the SRS).
export type PageId =
  | 'dashboard' | 'intake' | 'workspace'
  | 'reference' | 'specs' | 'prices'
  | 'budget' | 'offers' | 'reports'

export interface ScreenMeta {
  id: PageId
  title: string
  group: 'Planning' | 'Governance' | 'Commercial'
  purpose: string
  stories: { id: string; title: string }[]
  step: number
}

export const SCREENS: ScreenMeta[] = [
  {
    id: 'dashboard', title: 'Dashboard', group: 'Planning', step: 2,
    purpose: 'Project command center: counts, tender-cycle stages and standards-chain readiness.',
    stories: [{ id: '#84134', title: 'View Project Command Center Dashboard' }],
  },
  {
    id: 'intake', title: 'Project Setup', group: 'Planning', step: 3,
    purpose: 'Create a project and register its approved setup and source design files.',
    stories: [
      { id: '#84133', title: 'Create New BOQ Planning Project' },
      { id: '#81267', title: 'Register Project Setup and Approved Source' },
    ],
  },
  {
    id: 'workspace', title: 'Project Workspace', group: 'Planning', step: 4,
    purpose: 'Build departments and rooms, plan room equipment and track variance.',
    stories: [
      { id: '#84135', title: 'Build Department Structure' },
      { id: '#84764', title: 'Build Room Structure' },
      { id: '#84136', title: 'Plan Room Equipment, Required Qty and Variance' },
      { id: '#84765', title: 'Clear Room Retaining Baseline' },
      { id: '#84137', title: 'View Equipment Specs and MEP Requirements' },
    ],
  },
  {
    id: 'reference', title: 'Department Equipment Reference', group: 'Governance', step: 5,
    purpose: 'Governed essential-equipment standard per department, shared across all projects.',
    stories: [{ id: '#81271', title: 'Maintain Governed Department Equipment Reference' }],
  },
  {
    id: 'specs', title: 'Equipment Specs', group: 'Governance', step: 5,
    purpose: 'Technical specification library per equipment, shared across all projects.',
    stories: [],
  },
  {
    id: 'prices', title: 'Price Master', group: 'Governance', step: 6,
    purpose: 'Approved and pending price evidence per reference equipment.',
    stories: [
      { id: '#84138', title: 'Update Reference Equipment Price' },
      { id: '#84139', title: 'Bulk Import Approved Price List' },
    ],
  },
  {
    id: 'budget', title: 'Budget', group: 'Commercial', step: 7,
    purpose: 'Required total from required quantities and latest approved landed cost.',
    stories: [{ id: '#81274', title: 'View and Export Budget Estimate' }],
  },
  {
    id: 'offers', title: 'Offers & Evaluation', group: 'Commercial', step: 8,
    purpose: 'Supplier offers, the mandatory gate, full technical evaluation and ranking.',
    stories: [
      { id: '#84140', title: 'Submit Supplier Offer for Technical Evaluation' },
      { id: '#84763', title: 'Score the Mandatory Gate' },
      { id: '#81277', title: 'Complete Full Technical Evaluation & Ranking' },
    ],
  },
  {
    id: 'reports', title: 'Reports', group: 'Commercial', step: 9,
    purpose: 'BOQ, specs, equipment requirements and tender summary, exported to Excel.',
    stories: [{ id: '#84141', title: 'Generate and Export BOQ Reports' }],
  },
]

export const screen = (id: PageId) => SCREENS.find((s) => s.id === id)!
