import React, { useEffect, useRef } from 'react';
import type { ColorBarcodeBin } from '@shared/types';
import { getSafeCanvasDpr } from '../lanePresets';

export interface ColorLaneProps {
  barcode: readonly ColorBarcodeBin[];
  trackWidth: number;
  stripHeight: number;
  rowHeight: number;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
}

export const ColorLane = React.memo(function ColorLane({
  barcode,
  trackWidth,
  stripHeight,
  rowHeight,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: ColorLaneProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || trackWidth <= 0 || stripHeight <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = getSafeCanvasDpr(trackWidth);
    const backingW = Math.max(1, Math.round(trackWidth * dpr));
    const backingH = Math.max(1, Math.round(stripHeight * dpr));

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, trackWidth, stripHeight);

    const n = barcode.length;
    if (n === 0) return;

    if (n === 1) {
      const b = barcode[0];
      ctx.fillStyle = `rgb(${b.r}, ${b.g}, ${b.b})`;
      ctx.fillRect(0, 0, trackWidth, stripHeight);
      return;
    }

    // Smooth interpolated horizontal color barcode via linear gradient stops
    const grad = ctx.createLinearGradient(0, 0, trackWidth, 0);
    const maxStops = Math.min(n, 480);
    for (let i = 0; i < maxStops; i += 1) {
      const ratio = maxStops === 1 ? 0 : i / (maxStops - 1);
      const binIdx = Math.min(n - 1, Math.round(ratio * (n - 1)));
      const bin = barcode[binIdx];
      grad.addColorStop(ratio, `rgb(${bin.r}, ${bin.g}, ${bin.b})`);
    }

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, trackWidth, stripHeight);
  }, [barcode, trackWidth, stripHeight]);

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative flex shrink-0 cursor-pointer items-center overflow-hidden border-b border-line bg-surface-1/30"
      style={{ height: rowHeight, width: trackWidth }}
    >
      {barcode.length > 0 ? (
        <canvas
          ref={canvasRef}
          className="block w-full"
          style={{ width: trackWidth, height: stripHeight }}
        />
      ) : (
        <div
          className="w-full bg-surface-2"
          style={{ height: stripHeight }}
        />
      )}
    </div>
  );
});
