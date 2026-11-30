import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_CUT_CONFIG } from '@shared/analytics';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { usePrefsStore } from '@/state/prefsStore';
import { getSafeCanvasDpr, readCssToken } from '../lanePresets';

export interface DetectionLaneProps {
  predictions: readonly number[];
  frameTimesSec?: readonly number[];
  threshold: number;
  trackWidth: number;
  height: number;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onBeginThresholdGesture: () => void;
  onChangeThreshold: (threshold: number) => void;
  onEndThresholdGesture: () => void;
  onResetThreshold: () => void;
  onDraggingThresholdChange: (dragging: boolean) => void;
  onCaptureContextPoint: (clientX: number) => void;
  onContextMenuOpenChange: (open: boolean) => void;
  renderGeneralMenuItems: () => React.ReactNode;
}

const PAD_TOP = 6;
const PAD_BOTTOM = 4;

export const DetectionLane = React.memo(function DetectionLane({
  predictions,
  frameTimesSec,
  threshold,
  trackWidth,
  height,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onBeginThresholdGesture,
  onChangeThreshold,
  onEndThresholdGesture,
  onResetThreshold,
  onDraggingThresholdChange,
  onCaptureContextPoint,
  onContextMenuOpenChange,
  renderGeneralMenuItems,
}: DetectionLaneProps): React.JSX.Element {
  const { t } = useTranslation(['timeline', 'menu']);
  const theme = usePrefsStore((s) => s.theme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDraggingRef = useRef(false);

  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [contextThreshold, setContextThreshold] = useState(threshold);

  const plotHeight = Math.max(8, height - PAD_TOP - PAD_BOTTOM);
  const baseY = height - PAD_BOTTOM;
  const thresholdY = baseY - threshold * plotHeight;

  const clientYToThreshold = useCallback(
    (clientY: number): number => {
      const el = containerRef.current;
      if (!el) return threshold;
      const rect = el.getBoundingClientRect();
      const localY = clientY - rect.top;
      const raw = (baseY - localY) / plotHeight;
      return Math.max(0.05, Math.min(0.95, Math.round(raw * 100) / 100));
    },
    [baseY, plotHeight, threshold],
  );

  // Canvas rendering: faint area below threshold + crisp vertical stems above threshold
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || trackWidth <= 0 || height <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = getSafeCanvasDpr(trackWidth);
    const backingW = Math.max(1, Math.round(trackWidth * dpr));
    const backingH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, trackWidth, height);

    const detectColor = readCssToken(canvas, '--color-viz-detect', 'rgb(242, 85, 90)');
    const lineColor = readCssToken(canvas, '--color-line', 'rgba(255, 255, 255, 0.06)');

    // Single 50% gridline
    const midY = PAD_TOP + plotHeight * 0.5;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(trackWidth, midY);
    ctx.stroke();

    const total = predictions.length;
    if (total === 0) return;

    // Downsample to local-max per ~2px bin
    const binCount = Math.min(total, Math.max(160, Math.floor(trackWidth / 2)));
    const binX = new Float32Array(binCount);
    const binProb = new Float32Array(binCount);

    const duration = frameTimesSec?.[total];
    for (let b = 0; b < binCount; b += 1) {
      const startIdx = Math.floor((b / binCount) * total);
      const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) / binCount) * total));
      let peak = 0;
      for (let i = startIdx; i < endIdx && i < total; i += 1) {
        const v = predictions[i];
        if (v > peak) peak = v;
      }
      const position = frameTimesSec && duration
        ? (frameTimesSec[startIdx] + frameTimesSec[Math.min(endIdx, total)]) / (2 * duration)
        : (b + 0.5) / binCount;
      binX[b] = position * trackWidth;
      binProb[b] = Math.max(0, Math.min(1, peak));
    }

    // 1) Below-threshold signal rendered as a very faint continuous area
    ctx.save();
    ctx.fillStyle = detectColor;
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let b = 0; b < binCount; b += 1) {
      const capped = Math.min(binProb[b], threshold);
      const y = baseY - capped * plotHeight;
      ctx.lineTo(binX[b], y);
    }
    ctx.lineTo(trackWidth, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 2) Above-threshold spikes rendered as crisp vertical stems
    ctx.save();
    ctx.strokeStyle = detectColor;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let b = 0; b < binCount; b += 1) {
      const p = binProb[b];
      if (p >= threshold) {
        const x = Math.round(binX[b]) + 0.5;
        const yTop = baseY - p * plotHeight;
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, yTop);
      }
    }
    ctx.stroke();
    ctx.restore();
  }, [predictions, frameTimesSec, threshold, trackWidth, height, plotHeight, baseY, theme]);

  const handleThresholdPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      isDraggingRef.current = true;
      setIsDragging(true);
      onDraggingThresholdChange(true);
      onBeginThresholdGesture();
      onChangeThreshold(clientYToThreshold(e.clientY));
    },
    [
      clientYToThreshold,
      onBeginThresholdGesture,
      onChangeThreshold,
      onDraggingThresholdChange,
    ],
  );

  const handleThresholdPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      e.stopPropagation();
      onChangeThreshold(clientYToThreshold(e.clientY));
    },
    [clientYToThreshold, onChangeThreshold],
  );

  const handleThresholdPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      isDraggingRef.current = false;
      setIsDragging(false);
      onDraggingThresholdChange(false);
      onEndThresholdGesture();
    },
    [onDraggingThresholdChange, onEndThresholdGesture],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      setContextThreshold(clientYToThreshold(e.clientY));
      onCaptureContextPoint(e.clientX);
    },
    [clientYToThreshold, onCaptureContextPoint],
  );

  const isDefaultThreshold = Math.abs(threshold - DEFAULT_CUT_CONFIG.threshold) < 0.005;
  const badgeTop = Math.max(2, Math.min(height - 20, thresholdY - 9));

  return (
    <ContextMenu onOpenChange={onContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          ref={containerRef}
          onContextMenu={handleContextMenu}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="relative shrink-0 cursor-crosshair border-b border-line bg-surface-1/50"
          style={{ height, width: trackWidth }}
        >
          <canvas
            ref={canvasRef}
            className="block h-full w-full"
            style={{ width: trackWidth, height }}
          />

          {/* Draggable horizontal threshold reference line */}
          <div
            role="slider"
            aria-label={t('timeline:threshold')}
            aria-valuemin={0.05}
            aria-valuemax={0.95}
            aria-valuenow={threshold}
            onPointerDown={handleThresholdPointerDown}
            onPointerMove={handleThresholdPointerMove}
            onPointerUp={handleThresholdPointerUp}
            onPointerCancel={handleThresholdPointerUp}
            className="absolute inset-x-0 z-20 flex h-3 -translate-y-1/2 cursor-ns-resize items-center"
            style={{ top: thresholdY }}
          >
            <div
              className={`w-full border-t border-dashed border-viz-detect transition-opacity ${
                isDragging ? 'opacity-100' : isHovered ? 'opacity-90' : 'opacity-65'
              }`}
            />
          </div>

          {/* Threshold numeric readout badge shown ONLY on hover or drag */}
          {(isHovered || isDragging) && (
            <div className="pointer-events-none absolute inset-0 z-20 flex">
              <div
                className="sticky left-1.5 h-fit rounded-[4px] border border-viz-detect/50 bg-surface-2/95 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-fg-1"
                style={{ marginTop: badgeTop }}
              >
                {t('timeline:thresholdValue', { value: threshold.toFixed(2) })}
              </div>
            </div>
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        <ContextMenuItem onSelect={() => onChangeThreshold(contextThreshold)}>
          {t('menu:context.setThresholdHere', { value: contextThreshold.toFixed(2) })}
        </ContextMenuItem>
        <ContextMenuItem disabled={isDefaultThreshold} onSelect={onResetThreshold}>
          {t('menu:context.resetThreshold')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        {renderGeneralMenuItems()}
      </ContextMenuContent>
    </ContextMenu>
  );
});
