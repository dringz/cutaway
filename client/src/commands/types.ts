import type { LucideIcon } from 'lucide-react';
import type { AnalysisDetail, ShotSegment } from '@shared/types';
import type { HistoryEntry } from '@/lib/history';
import type {
  DensityPref,
  LanguagePref,
  ThemePref,
  TimelinePreset,
  ViewMode,
} from '@/state/prefsStore';
import type { AppPage } from '@/state/uiStore';

export type CommandCategory = 'file' | 'edit' | 'view' | 'playback' | 'help';

export interface CommandContext {
  activePage: AppPage;
  analysis: AnalysisDetail | null;
  activeId: string | null;
  shots: ShotSegment[];
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  loopActiveShot: boolean;
  viewMode: ViewMode;
  showLibrary: boolean;
  showInspector: boolean;
  density: DensityPref;
  theme: ThemePref;
  pointerCursor: boolean;
  language: LanguagePref;
  timelinePreset: TimelinePreset;
  canUndo: boolean;
  canRedo: boolean;
  undoMeta: HistoryEntry | null;
  redoMeta: HistoryEntry | null;
  hasModalOpen: boolean;
}

export interface Command {
  id: string;
  category: CommandCategory;
  titleKey: string;
  titleParams?: Record<string, string | number>;
  icon?: LucideIcon;
  shortcut?: string;
  altShortcuts?: string[];
  allowInInput?: boolean;
  allowWhenModalOpen?: boolean;
  when?: (ctx: CommandContext) => boolean;
  checked?: (ctx: CommandContext) => boolean;
  run: (ctx: CommandContext, args?: unknown) => void | Promise<void>;
}
