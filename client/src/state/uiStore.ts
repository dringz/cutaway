import { create } from 'zustand';
import type { ShotSegment } from '@shared/types';

export type ImportTab = 'upload' | 'local-path';

export type TimelineZoomAction =
  | { type: 'in' }
  | { type: 'out' }
  | { type: 'fit' }
  | { type: 'toShot'; shot: ShotSegment };

export type TimelineZoomHandler = (action: TimelineZoomAction) => void;

export interface UIStore {
  importOpen: boolean;
  importInitialTab: ImportTab;
  pendingDropFiles: File[];
  shortcutsOpen: boolean;
  commandPaletteOpen: boolean;
  aboutOpen: boolean;
  librarySearchOpen: boolean;
  librarySearchFocusSeq: number;
  editingTitleTrigger: number;
  editingNoteShotIndex: number | null;
  timelineZoomHandler: TimelineZoomHandler | null;
  timelineZoomCommand: { action: TimelineZoomAction; seq: number } | null;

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
  setLibrarySearchOpen: (open: boolean) => void;
  focusLibrarySearch: () => void;
  triggerRenameTitle: () => void;
  setEditingNoteShotIndex: (index: number | null) => void;
  registerTimelineZoomHandler: (handler: TimelineZoomHandler | null) => void;
  dispatchTimelineZoom: (action: TimelineZoomAction) => void;
}

let zoomCommandSeq = 0;

export const useUIStore = create<UIStore>((set, get) => ({
  importOpen: false,
  importInitialTab: 'upload',
  pendingDropFiles: [],
  shortcutsOpen: false,
  commandPaletteOpen: false,
  aboutOpen: false,
  librarySearchOpen: false,
  librarySearchFocusSeq: 0,
  editingTitleTrigger: 0,
  editingNoteShotIndex: null,
  timelineZoomHandler: null,
  timelineZoomCommand: null,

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

  setLibrarySearchOpen: (librarySearchOpen) => set({ librarySearchOpen }),
  focusLibrarySearch: () =>
    set((s) => ({
      librarySearchOpen: true,
      librarySearchFocusSeq: s.librarySearchFocusSeq + 1,
    })),

  triggerRenameTitle: () => set((s) => ({ editingTitleTrigger: s.editingTitleTrigger + 1 })),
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
