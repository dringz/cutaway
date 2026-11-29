import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Search } from 'lucide-react';
import { useCommandContext, useCommandList } from '@/commands/useCommand';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/state/uiStore';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export function CommandPalette(): React.JSX.Element {
  const { t } = useTranslation(['menu', 'common']);
  const open = useUIStore((s) => s.commandPaletteOpen);
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen);

  const ctx = useCommandContext();
  const commands = useCommandList();

  const [query, setQuery] = React.useState('');
  const [selectedIndex, setSelectedIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);

  const rawT = t as unknown as (key: string, params?: Record<string, string | number>) => string;

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  const filtered = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();

    const mapped = commands.map((bound) => {
      let title = rawT(bound.command.titleKey, bound.command.titleParams);
      if (bound.command.id === 'edit.undo' && ctx.canUndo && ctx.undoMeta) {
        const action = rawT(ctx.undoMeta.labelKey, ctx.undoMeta.labelParams);
        if (action) title = t('menu:commands.undoNamed', { action });
      } else if (bound.command.id === 'edit.redo' && ctx.canRedo && ctx.redoMeta) {
        const action = rawT(ctx.redoMeta.labelKey, ctx.redoMeta.labelParams);
        if (action) title = t('menu:commands.redoNamed', { action });
      }
      const categoryLabel = rawT(`menu:categories.${bound.command.category}`);
      return {
        ...bound,
        title,
        categoryLabel,
      };
    });

    const matches = normalized
      ? mapped.filter(
          (item) =>
            item.title.toLowerCase().includes(normalized) ||
            item.categoryLabel.toLowerCase().includes(normalized) ||
            item.shortcutText.toLowerCase().includes(normalized),
        )
      : mapped;

    // Prioritize enabled commands first while preserving definition order
    return [...matches].sort((a, b) => Number(b.enabled) - Number(a.enabled));
  }, [commands, query, rawT, t, ctx.canUndo, ctx.undoMeta, ctx.canRedo, ctx.redoMeta]);

  React.useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  React.useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-index="${selectedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  const executeSelected = (index: number) => {
    const item = filtered[index];
    if (!item || !item.enabled) return;
    setOpen(false);
    // Defer execution slightly so modal closes cleanly before focus-sensitive actions
    window.setTimeout(() => {
      item.run();
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSelected(selectedIndex);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        hideClose
        className="top-[14vh] flex h-[420px] max-h-[72vh] w-[560px] max-w-[92vw] translate-y-0 flex-col overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">{t('menu:commandPalette.title')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('menu:commandPalette.placeholder')}
        </DialogDescription>

        {/* Search Input */}
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-3.5">
          <Search className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.75} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('menu:commandPalette.placeholder')}
            className="h-full w-full bg-transparent text-[14px] text-fg-1 placeholder:text-fg-3 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 select-text"
          />
          <kbd className="shrink-0 rounded-sm border border-line-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-3">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-fg-3">
              {t('menu:commandPalette.empty')}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.command.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.command.id}
                  type="button"
                  data-palette-index={idx}
                  disabled={!item.enabled}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeSelected(idx)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-[13px] cursor-pointer',
                    isSelected && item.enabled
                      ? 'bg-accent-soft text-fg-1'
                      : isSelected
                        ? 'bg-surface-2 text-fg-disabled'
                        : 'text-fg-1 hover:bg-surface-2',
                    !item.enabled && 'cursor-not-allowed text-fg-disabled',
                  )}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {Icon ? (
                      <Icon
                        className={cn(
                          'h-4 w-4',
                          isSelected && item.enabled ? 'text-accent' : 'text-fg-3',
                        )}
                        strokeWidth={1.75}
                      />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-fg-3/50" />
                    )}
                  </span>

                  <span className="min-w-0 flex-1 truncate">{item.title}</span>

                  {item.checked && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={2} />
                  )}

                  <span className="shrink-0 text-[12px] text-fg-3">{item.categoryLabel}</span>

                  {item.shortcutText && (
                    <kbd className="ml-1 shrink-0 rounded-sm border border-line-strong bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-2">
                      {item.shortcutText}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
