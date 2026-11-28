import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';
import { COMMANDS } from '@/commands/definitions';
import { formatShortcut } from '@/commands/formatShortcut';
import type { Command, CommandCategory } from '@/commands/types';
import { useUIStore } from '@/state/uiStore';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const CATEGORY_ORDER: readonly CommandCategory[] = ['playback', 'edit', 'view', 'file', 'help'];

export function ShortcutsDialog(): React.JSX.Element {
  const { t } = useTranslation(['menu', 'common']);
  const open = useUIStore((s) => s.shortcutsOpen);
  const setOpen = useUIStore((s) => s.setShortcutsOpen);
  const [query, setQuery] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setQuery('');
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  const rawT = t as unknown as (key: string, params?: Record<string, string | number>) => string;

  const grouped = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const withShortcuts = COMMANDS.filter((cmd) => Boolean(cmd.shortcut));

    const result: Array<{ category: CommandCategory; label: string; items: Command[] }> = [];

    for (const category of CATEGORY_ORDER) {
      const categoryLabel = rawT(`menu:categories.${category}`);
      const items = withShortcuts.filter((cmd) => {
        if (cmd.category !== category) return false;
        if (!normalized) return true;
        const title = rawT(cmd.titleKey, cmd.titleParams).toLowerCase();
        const shortcutText = cmd.shortcut ? formatShortcut(cmd.shortcut).toLowerCase() : '';
        return (
          title.includes(normalized) ||
          categoryLabel.toLowerCase().includes(normalized) ||
          shortcutText.includes(normalized)
        );
      });
      if (items.length > 0) {
        result.push({ category, label: categoryLabel, items });
      }
    }

    return result;
  }, [query, rawT]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex h-[560px] max-h-[82vh] w-[560px] max-w-[92vw] flex-col overflow-hidden p-0">
        <div className="shrink-0 p-5 pb-3">
          <DialogHeader>
            <DialogTitle>{t('menu:shortcuts.title')}</DialogTitle>
            <DialogDescription>{t('menu:shortcuts.description')}</DialogDescription>
          </DialogHeader>

          <div className="relative mt-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3"
              strokeWidth={1.75}
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('menu:shortcuts.searchPlaceholder')}
              className="h-9 w-full rounded-md border border-line-strong bg-surface-2 pl-9 pr-8 text-[13px] text-fg-1 placeholder:text-fg-3 outline-none transition-colors focus:border-accent select-text"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('common:clear')}
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-fg-3">
              {t('menu:shortcuts.empty')}
            </div>
          ) : (
            <div className="space-y-5">
              {grouped.map((group) => (
                <section key={group.category} className="space-y-1.5">
                  <h3 className="text-[12px] font-semibold text-fg-3">{group.label}</h3>
                  <div className="divide-y divide-line rounded-md bg-surface-2/60">
                    {group.items.map((cmd) => {
                      const Icon = cmd.icon;
                      const primaryShortcut = cmd.shortcut ? formatShortcut(cmd.shortcut) : '';
                      const altList = (cmd.altShortcuts ?? []).map((s) => formatShortcut(s));
                      return (
                        <div
                          key={cmd.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5 text-fg-1">
                            {Icon && (
                              <Icon
                                className="h-3.5 w-3.5 shrink-0 text-fg-3"
                                strokeWidth={1.75}
                              />
                            )}
                            <span className="truncate">{rawT(cmd.titleKey, cmd.titleParams)}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {primaryShortcut && (
                              <kbd className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-sm border border-line-strong bg-surface-3 px-1.5 font-mono text-[11px] tabular-nums text-fg-1">
                                {primaryShortcut}
                              </kbd>
                            )}
                            {altList.map((alt) => (
                              <kbd
                                key={alt}
                                className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-sm border border-line bg-surface-2 px-1.5 font-mono text-[11px] tabular-nums text-fg-2"
                              >
                                {alt}
                              </kbd>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
