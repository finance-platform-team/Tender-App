import type { ReactNode } from 'react'
import { FileInput, FileSpreadsheet, FolderKanban, LayoutDashboard, ListChecks, Scale, Tags, Wallet } from 'lucide-react'
import type { PageId } from '../screens'

export const PAGE_ICONS: Record<PageId, ReactNode> = {
  dashboard: <LayoutDashboard />,
  intake: <FileInput />,
  workspace: <FolderKanban />,
  reference: <ListChecks />,
  prices: <Tags />,
  budget: <Wallet />,
  offers: <Scale />,
  reports: <FileSpreadsheet />,
}
