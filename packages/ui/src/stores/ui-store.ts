import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface UiState {
  sidebarCollapsed: boolean;
  /** Limits lists to one branch. Null means every branch. */
  branch: { id: string; name: string } | null;
  /** Columns each table has hidden, by table name. */
  hiddenColumns: Record<string, string[]>;
  toggleSidebar: () => void;
  setBranch: (branch: UiState['branch']) => void;
  setHiddenColumns: (table: string, columns: string[]) => void;
}

/** Screen preferences only. Nothing private is kept in the browser. */
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      branch: null,
      hiddenColumns: {},
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setBranch: (branch) => set({ branch }),
      setHiddenColumns: (table, columns) => set((s) => ({ hiddenColumns: { ...s.hiddenColumns, [table]: columns } })),
    }),
    { name: 'kore-enterprise-ui' },
  ),
);
