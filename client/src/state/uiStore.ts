import { create } from 'zustand';
import type { ShotSegment } from '@shared/types';
import { usePrefsStore } from '@/state/prefsStore';

export type ImportTab = 'upload' | 'local-path';
export type AppPage = 'workspace' | 'library' | 'settings';

export type TimelineZoomAction =
  | { type: 'in' }
  | { type: 'out' }
  | { type: 'fit' }
  | { type: 'toShot'; shot: ShotSegment };

export type TimelineZoomHandler = (action: TimelineZoomAction) => void;

export interface UIStore {
  activePage: AppPage;
  previousPage: 'workspace' | 'library';
  settingsSection: string;
  importOpen: boolean;
  importInitialTab: ImportTab;
  pendingDropFiles: File[];
  shortcutsOpen: boolean;
  commandPaletteOpen: boolean;
  aboutOpen: boolean;
  frameExportFailed: boolean;
  setFrameExportFailed: (failed: boolean) => void;
  onboardingOpen: boolean;
  librarySearchOpen: boolean;
  librarySearchFocusSeq: number;
  editingTitleTrigger: number;
  newGroupTrigger: number;
  editingNoteShotIndex: number | null;
  timelineZoomHandler: TimelineZoomHandler | null;
  timelineZoomCommand: { action: TimelineZoomAction; seq: number } | null;

  setActivePage: (page: AppPage) => void;
  toggleSettingsPage: () => void;
  setSettingsSection: (section: string) => void;
  openImport: (tab?: ImportTab, files?: File[]) => void;
  setImportOpen: (open: boolean) => void;
  setImportInitialTab: (tab: ImportTab) => void;
  setPendingDropFiles: (files: File[]) => void;
  clearPendingDropFiles: () => void;
  setShortcutsOpen: (open: boolean) => void;
  toggleShortcuts: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;
  setAboutOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setLibrarySearchOpen: (open: boolean) => void;
  focusLibrarySearch: () => void;
  triggerRenameTitle: () => void;
  triggerNewGroup: () => void;
  setEditingNoteShotIndex: (index: number | null) => void;
  registerTimelineZoomHandler: (handler: TimelineZoomHandler | null) => void;
  dispatchTimelineZoom: (action: TimelineZoomAction) => void;
}

let zoomCommandSeq = 0;

function getInitialStartupPage(): 'workspace' | 'library' {
  try {
    return usePrefsStore.getState().startupPage === 'library' ? 'library' : 'workspace';
  } catch {
    return 'workspace';
  }
}

const initialStartupPage = getInitialStartupPage();

export const useUIStore = create<UIStore>((set, get) => ({
  activePage: initialStartupPage,
  previousPage: initialStartupPage,
  settingsSection: 'appearance',
  importOpen: false,
  importInitialTab: 'upload',
  pendingDropFiles: [],
  shortcutsOpen: false,
  commandPaletteOpen: false,
  aboutOpen: false,
  frameExportFailed: false,
  setFrameExportFailed: (frameExportFailed) => set({ frameExportFailed }),
  onboardingOpen: false,
  librarySearchOpen: false,
  librarySearchFocusSeq: 0,
  editingTitleTrigger: 0,
  newGroupTrigger: 0,
  editingNoteShotIndex: null,
  timelineZoomHandler: null,
  timelineZoomCommand: null,

  setActivePage: (page) => {
    set((s) => {
      if (page === 'settings') {
        return {
          activePage: 'settings',
          previousPage: s.activePage === 'settings' ? s.previousPage : s.activePage,
        };
      }
      return {
        activePage: page,
        previousPage: page,
      };
    });
  },

  toggleSettingsPage: () => {
    set((s) => {
      if (s.activePage === 'settings') {
        return { activePage: s.previousPage };
      }
      return {
        activePage: 'settings',
        previousPage: s.activePage,
      };
    });
  },

  setSettingsSection: (settingsSection) => set({ settingsSection }),

  openImport: (tab = 'upload', files) => {
    set({
      importOpen: true,
      importInitialTab: tab,
      pendingDropFiles: files ? [...files] : [],
    });
  },

  setImportOpen: (importOpen) => {
    set((s) => ({
      importOpen,
      pendingDropFiles: importOpen ? s.pendingDropFiles : [],
    }));
  },

  setImportInitialTab: (importInitialTab) => set({ importInitialTab }),
  setPendingDropFiles: (pendingDropFiles) => set({ pendingDropFiles: [...pendingDropFiles] }),
  clearPendingDropFiles: () => set({ pendingDropFiles: [] }),

  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  toggleShortcuts: () => set((s) => ({ shortcutsOpen: !s.shortcutsOpen })),

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  toggleCommandPalette: () => set((s) => ({ commandPaletteOpen: !s.commandPaletteOpen })),

  setAboutOpen: (aboutOpen) => set({ aboutOpen }),
  setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),

  setLibrarySearchOpen: (librarySearchOpen) => set({ librarySearchOpen }),
  focusLibrarySearch: () =>
    set((s) => ({
      librarySearchOpen: true,
      librarySearchFocusSeq: s.librarySearchFocusSeq + 1,
    })),

  triggerRenameTitle: () => set((s) => ({ editingTitleTrigger: s.editingTitleTrigger + 1 })),
  triggerNewGroup: () => set((s) => ({ newGroupTrigger: s.newGroupTrigger + 1 })),
  setEditingNoteShotIndex: (editingNoteShotIndex) => set({ editingNoteShotIndex }),

  registerTimelineZoomHandler: (timelineZoomHandler) => set({ timelineZoomHandler }),

  dispatchTimelineZoom: (action) => {
    const handler = get().timelineZoomHandler;
    if (handler) {
      handler(action);
    }
    zoomCommandSeq += 1;
    set({ timelineZoomCommand: { action, seq: zoomCommandSeq } });
  },
}));
