import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Clapperboard, LayoutGrid, Settings } from 'lucide-react';
import { formatShortcut } from '@/commands/formatShortcut';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/state/uiStore';
import { JobsIndicator } from '@/components/jobs/JobsIndicator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface RailButtonProps {
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
}

function RailButton({
  label,
  shortcut,
  active,
  onClick,
  icon,
}: RailButtonProps): React.JSX.Element {
  return (
    <div className="relative flex w-full items-center justify-center">
      {active && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-r-full bg-accent"
        />
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onClick}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer select-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              active
                ? 'bg-chrome-active text-fg-1'
                : 'text-fg-3 hover:bg-chrome-hover hover:text-fg-1',
            )}
          >
            {icon}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          <span>{label}</span>
          {shortcut && (
            <span className="ml-2 font-mono text-[11px] text-fg-3">
              {formatShortcut(shortcut)}
            </span>
          )}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function ActivityRail(): React.JSX.Element {
  const { t } = useTranslation(['common']);
  const activePage = useUIStore((s) => s.activePage);
  const setActivePage = useUIStore((s) => s.setActivePage);
  const toggleSettingsPage = useUIStore((s) => s.toggleSettingsPage);

  return (
    <nav
      aria-label={t('common:appName')}
      className="flex w-[var(--rail-w)] shrink-0 flex-col items-center justify-between bg-app py-1.5 pb-[var(--panel-gap)] select-none"
    >
      {/* Top: Primary Navigation */}
      <div className="flex w-full flex-col items-center gap-1.5">
        <RailButton
          label={t('common:pages.workspace')}
          shortcut="Mod+1"
          active={activePage === 'workspace'}
          onClick={() => setActivePage('workspace')}
          icon={<Clapperboard className="h-[17px] w-[17px]" strokeWidth={1.75} />}
        />
        <RailButton
          label={t('common:pages.library')}
          shortcut="Mod+2"
          active={activePage === 'library'}
          onClick={() => setActivePage('library')}
          icon={<LayoutGrid className="h-[17px] w-[17px]" strokeWidth={1.75} />}
        />
      </div>

      {/* Bottom: Jobs Indicator + Settings */}
      <div className="flex w-full flex-col items-center gap-1.5">
        <div className="relative flex w-full items-center justify-center">
          <JobsIndicator variant="rail" />
        </div>

        <RailButton
          label={t('common:pages.settings')}
          shortcut="Mod+,"
          active={activePage === 'settings'}
          onClick={toggleSettingsPage}
          icon={<Settings className="h-[17px] w-[17px]" strokeWidth={1.75} />}
        />
      </div>
    </nav>
  );
}
