import * as React from 'react';
import { DEFAULT_CUT_CONFIG } from '@shared/analytics';
import { cn } from '@/lib/utils';
import { usePrefsStore } from '@/state/prefsStore';

export interface LiveSpikesProps {
  spikes?: number[];
  /** 0..1 horizontal scan extent for the live scanning edge (defaults to 1 when complete). */
  progress?: number;
  threshold?: number;
  height?: number;
  className?: string;
}

function readCssVar(el: HTMLElement, name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(el).getPropertyValue(name).trim();
  return val || fallback;
}

export const LiveSpikes = React.memo(function LiveSpikes({
  spikes,
  progress,
  threshold = DEFAULT_CUT_CONFIG.threshold,
  height = 136,
  className,
}: LiveSpikesProps): React.JSX.Element {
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

    const padTop = 10;
    const padBottom = 8;
    const plotH = Math.max(1, size.height - padTop - padBottom);
    const baseY = padTop + plotH;

    const safeThreshold = Number.isFinite(threshold)
      ? Math.max(0.05, Math.min(0.95, threshold))
      : DEFAULT_CUT_CONFIG.threshold;
    const thresholdY = padTop + plotH * (1 - safeThreshold);

    const lineStrong = readCssVar(canvas, '--color-line-strong', 'rgb(255 255 255 / 0.12)');
    const cutColor = readCssVar(canvas, '--color-cut', 'rgb(242 85 90)');
    const detectColor = readCssVar(canvas, '--color-viz-detect', cutColor);
    const accentColor = readCssVar(canvas, '--color-accent', 'rgb(110 119 255)');
    const fg3 = readCssVar(canvas, '--color-fg-3', 'rgb(108 112 122)');

    // Subtle baseline
    ctx.strokeStyle = lineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, baseY + 0.5);
    ctx.lineTo(size.width, baseY + 0.5);
    ctx.stroke();

    // Dashed threshold line
    ctx.save();
    ctx.strokeStyle = fg3;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(thresholdY) + 0.5);
    ctx.lineTo(size.width, Math.round(thresholdY) + 0.5);
    ctx.stroke();
    ctx.restore();

    const clampedProgress =
      progress !== undefined && Number.isFinite(progress)
        ? Math.max(0, Math.min(1, progress))
        : 1;

    if (spikes && spikes.length > 0) {
      const drawWidth = Math.max(2, size.width * clampedProgress);
      const count = spikes.length;
      const stepX = count > 1 ? drawWidth / (count - 1) : drawWidth;

      // Subtle area fill for overall confidence profile (especially below threshold)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      for (let i = 0; i < count; i += 1) {
        const raw = spikes[i];
        const v = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
        const x = count > 1 ? i * stepX : drawWidth;
        const y = padTop + plotH * (1 - v);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(drawWidth, baseY);
      ctx.closePath();
      ctx.fillStyle = detectColor;
      ctx.globalAlpha = 0.14;
      ctx.fill();

      // Faint baseline curve stroke
      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        const raw = spikes[i];
        const v = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
        const x = count > 1 ? i * stepX : drawWidth;
        const y = padTop + plotH * (1 - v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = detectColor;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      // Crisp cut stems above threshold
      ctx.save();
      ctx.strokeStyle = cutColor;
      ctx.fillStyle = cutColor;
      ctx.lineWidth = 1.5;

      for (let i = 0; i < count; i += 1) {
        const raw = spikes[i];
        const v = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
        if (v < safeThreshold) continue;
        const x = Math.round(count > 1 ? i * stepX : drawWidth) + 0.5;
        const y = padTop + plotH * (1 - v);

        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Live scanning edge indicator while still inferring
      if (clampedProgress > 0 && clampedProgress < 0.995) {
        const edgeX = Math.min(size.width - 1, Math.max(1, drawWidth));

        // Trailing soft wash
        const washW = Math.min(36, edgeX);
        const grad = ctx.createLinearGradient(edgeX - washW, 0, edgeX, 0);
        grad.addColorStop(0, 'rgb(110 119 255 / 0)');
        grad.addColorStop(1, 'rgb(110 119 255 / 0.16)');
        ctx.fillStyle = grad;
        ctx.fillRect(edgeX - washW, padTop, washW, plotH);

        // Crisp vertical scanner hairline
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(edgeX, padTop);
        ctx.lineTo(edgeX, baseY);
        ctx.stroke();
      }
    }

    ctx.restore();
  }, [spikes, progress, threshold, size.width, size.height, theme]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={cn('relative w-full overflow-hidden rounded-md bg-surface-2', className)}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
});
