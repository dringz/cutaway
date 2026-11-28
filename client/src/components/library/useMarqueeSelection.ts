import * as React from 'react';

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface UseMarqueeSelectionOptions {
  containerRef: React.RefObject<HTMLElement | null>;
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (nextIds: Set<string>) => void;
  enabled?: boolean;
}

export interface UseMarqueeSelectionResult {
  marqueeRect: MarqueeRect | null;
  isMarqueeActive: boolean;
  onContainerMouseDown: (e: React.MouseEvent<HTMLElement>) => void;
  didJustMarqueeRef: React.RefObject<boolean>;
}

const DRAG_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 36;
const AUTO_SCROLL_MAX_SPEED = 14;
const INTERACTIVE_SELECTOR =
  '[data-library-item-id], button, input, textarea, select, a, [role="menuitem"], [data-no-marquee="true"]';

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

/**
 * Rubber-band marquee box selection hook for scrollable Library Grid/List containers.
 * Coordinates are stored in container-content space so scrolling keeps the anchor pinned.
 */
export function useMarqueeSelection({
  containerRef,
  selectedIds,
  onSelectionChange,
  enabled = true,
}: UseMarqueeSelectionOptions): UseMarqueeSelectionResult {
  const [marqueeRect, setMarqueeRect] = React.useState<MarqueeRect | null>(null);
  const [isMarqueeActive, setIsMarqueeActive] = React.useState(false);

  const selectedIdsRef = React.useRef(selectedIds);
  selectedIdsRef.current = selectedIds;

  const onSelectionChangeRef = React.useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const didJustMarqueeRef = React.useRef(false);

  const dragStateRef = React.useRef<{
    startContentX: number;
    startContentY: number;
    lastClientX: number;
    lastClientY: number;
    additive: boolean;
    baseSelection: Set<string>;
    activated: boolean;
    lastCommitted: Set<string>;
    rafId: number | null;
    autoScrollRafId: number | null;
  } | null>(null);

  React.useEffect(() => {
    return () => {
      const state = dragStateRef.current;
      if (state) {
        if (state.rafId !== null) window.cancelAnimationFrame(state.rafId);
        if (state.autoScrollRafId !== null) window.cancelAnimationFrame(state.autoScrollRafId);
        dragStateRef.current = null;
      }
    };
  }, []);

  const onContainerMouseDown = React.useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (!enabled) return;
      // Primary mouse button only
      if (e.button !== 0) return;

      const container = containerRef.current;
      if (!container) return;

      // Ignore clicks on cards, rows, buttons, inputs, or menus
      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }

      // Ignore clicks on the container's native scrollbar gutter
      const rect = container.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      if (relX >= container.clientWidth || relY >= container.clientHeight) {
        return;
      }

      const startContentX = relX + container.scrollLeft;
      const startContentY = relY + container.scrollTop;
      const additive = e.ctrlKey || e.metaKey;
      const baseSelection = additive ? new Set(selectedIdsRef.current) : new Set<string>();

      dragStateRef.current = {
        startContentX,
        startContentY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        additive,
        baseSelection,
        activated: false,
        lastCommitted: new Set(selectedIdsRef.current),
        rafId: null,
        autoScrollRafId: null,
      };

      const computeAndApply = () => {
        const state = dragStateRef.current;
        const el = containerRef.current;
        if (!state || !el) return;

        const cRect = el.getBoundingClientRect();
        const rawX = state.lastClientX - cRect.left + el.scrollLeft;
        const rawY = state.lastClientY - cRect.top + el.scrollTop;
        const curX = Math.max(0, Math.min(el.scrollWidth, rawX));
        const curY = Math.max(0, Math.min(el.scrollHeight, rawY));

        const dx = curX - state.startContentX;
        const dy = curY - state.startContentY;

        if (!state.activated) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
            return;
          }
          state.activated = true;
          setIsMarqueeActive(true);
        }

        const left = Math.min(state.startContentX, curX);
        const top = Math.min(state.startContentY, curY);
        const width = Math.abs(curX - state.startContentX);
        const height = Math.abs(curY - state.startContentY);
        const right = left + width;
        const bottom = top + height;

        setMarqueeRect({ left, top, width, height });

        const nextSelection = new Set(state.baseSelection);
        const nodes = el.querySelectorAll<HTMLElement>('[data-library-item-id]');
        for (const node of nodes) {
          const itemId = node.dataset.libraryItemId;
          if (!itemId) continue;

          const nRect = node.getBoundingClientRect();
          const nLeft = nRect.left - cRect.left + el.scrollLeft;
          const nTop = nRect.top - cRect.top + el.scrollTop;
          const nRight = nLeft + nRect.width;
          const nBottom = nTop + nRect.height;

          const intersects =
            nLeft < right && nRight > left && nTop < bottom && nBottom > top;

          if (intersects) {
            nextSelection.add(itemId);
          }
        }

        if (!setsEqual(state.lastCommitted, nextSelection)) {
          state.lastCommitted = nextSelection;
          onSelectionChangeRef.current(nextSelection);
        }
      };

      const stepAutoScroll = () => {
        const state = dragStateRef.current;
        const el = containerRef.current;
        if (!state || !el) return;
        state.autoScrollRafId = null;

        if (!state.activated) return;

        const cRect = el.getBoundingClientRect();
        let scrollDeltaY = 0;

        if (state.lastClientY < cRect.top + AUTO_SCROLL_EDGE_PX) {
          const ratio = Math.min(
            1,
            (cRect.top + AUTO_SCROLL_EDGE_PX - state.lastClientY) / AUTO_SCROLL_EDGE_PX,
          );
          scrollDeltaY = -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
        } else if (state.lastClientY > cRect.bottom - AUTO_SCROLL_EDGE_PX) {
          const ratio = Math.min(
            1,
            (state.lastClientY - (cRect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
          );
          scrollDeltaY = Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
        }

        if (scrollDeltaY !== 0) {
          const prevScrollTop = el.scrollTop;
          el.scrollTop = prevScrollTop + scrollDeltaY;
          if (el.scrollTop !== prevScrollTop) {
            computeAndApply();
            state.autoScrollRafId = window.requestAnimationFrame(stepAutoScroll);
          }
        }
      };

      const scheduleUpdate = () => {
        const state = dragStateRef.current;
        if (!state) return;
        if (state.rafId === null) {
          state.rafId = window.requestAnimationFrame(() => {
            if (!dragStateRef.current) return;
            dragStateRef.current.rafId = null;
            computeAndApply();
          });
        }
        if (state.autoScrollRafId === null) {
          state.autoScrollRafId = window.requestAnimationFrame(stepAutoScroll);
        }
      };

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const state = dragStateRef.current;
        if (!state) return;
        state.lastClientX = moveEvent.clientX;
        state.lastClientY = moveEvent.clientY;
        scheduleUpdate();
      };

      const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);

        const state = dragStateRef.current;
        dragStateRef.current = null;

        if (state) {
          if (state.rafId !== null) window.cancelAnimationFrame(state.rafId);
          if (state.autoScrollRafId !== null) window.cancelAnimationFrame(state.autoScrollRafId);

          if (state.activated) {
            didJustMarqueeRef.current = true;
            window.setTimeout(() => {
              didJustMarqueeRef.current = false;
            }, 0);
          } else if (!state.additive && selectedIdsRef.current.size > 0) {
            // Simple click on empty background clears selection
            onSelectionChangeRef.current(new Set());
          }
        }

        setIsMarqueeActive(false);
        setMarqueeRect(null);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [containerRef, enabled],
  );

  return {
    marqueeRect,
    isMarqueeActive,
    onContainerMouseDown,
    didJustMarqueeRef,
  };
}
