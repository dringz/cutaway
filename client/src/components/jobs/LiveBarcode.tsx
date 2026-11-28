import * as React from 'react';
import type { ColorBarcodeBin } from '@shared/types';
import { cn } from '@/lib/utils';
import { usePrefsStore } from '@/state/prefsStore';

export interface LiveBarcodeProps {
  bins?: ColorBarcodeBin[];
  /** 0..1 fraction of container width filled by the current bins or fallback progress bar. */
  progress?: number;
  height?: number;
  className?: string;
}

function readCssVar(el: HTMLElement, name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
}

export const LiveBarcode = React.memo(function LiveBarcode({
  bins,
  progress,
  height = 8,
  className,
}: LiveBarcodeProps): React.JSX.Element {
  const theme = usePrefsStore((s) => s.theme);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [size, setSize] = React.useState<{ width: number; height: number }>({
    width: 0,
    height,
  });

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) => {
        const nextW = Math.max(0, Math.round(rect.width));
        const nextH = Math.max(1, Math.round(rect.height || height));
        if (prev.width === nextW && prev.height === nextH) return prev;
        return { width: nextW, height: nextH };
      });
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [height]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;

    const dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
    const targetW = Math.round(size.width * dpr);
    const targetH = Math.round(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.width, size.height);

    const clampedProgress =
      progress !== undefined && Number.isFinite(progress)
        ? Math.max(0, Math.min(1, progress))
        : 1;

    const accentColor = readCssVar(canvas, '--color-accent', 'rgb(110 119 255)');

    if (bins && bins.length > 0) {
      const drawWidth = Math.max(2, size.width * clampedProgress);
      const binWidth = drawWidth / bins.length;

      for (let i = 0; i < bins.length; i += 1) {
        const bin = bins[i];
        const x0 = i * binWidth;
        const x1 = (i + 1) * binWidth;
        const r = Math.max(0, Math.min(255, Math.round(bin.r)));
        const g = Math.max(0, Math.min(255, Math.round(bin.g)));
        const b = Math.max(0, Math.min(255, Math.round(bin.b)));
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(Math.floor(x0), 0, Math.max(1, Math.ceil(x1) - Math.floor(x0)), size.height);
      }

      if (clampedProgress < 0.995) {
        const edgeX = Math.min(size.width - 1.5, Math.max(0, drawWidth - 1));
        ctx.fillStyle = accentColor;
        ctx.fillRect(edgeX, 0, 1.5, size.height);
      }
    } else if (clampedProgress > 0) {
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, size.width * clampedProgress, size.height);
    }

    ctx.restore();
  }, [bins, progress, size.width, size.height, theme]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={cn('relative w-full overflow-hidden rounded-sm bg-surface-3', className)}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
});
